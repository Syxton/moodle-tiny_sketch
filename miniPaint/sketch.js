/**
 * Sketch iframe controller: opens miniPaint and inserts the result into the editor.
 *
 * Upstream behaviour: if an image is selected it is opened as layer, otherwise testimage.png;
 * "Insert Sketch" inserts the canvas as new image (or replaces the selected one).
 *
 * Drawing template mode: if the target image is marked as drawing template
 * (data-sketch-template), the template is loaded as protected bottom layer (template-guard.js),
 * a previous drawing is restored above it, and "Insert Sketch" replaces the image with the
 * combined picture while storing template and drawing alone in data attributes
 * (amd/src/template.js).
 *
 * @package     tiny_sketch
 * @copyright   2017 Matt Davidson <davidso1@rose-hulman.com>
 * @copyright   2026 Dennis Pfahl, ssystems GmbH <dpfahl@ssystems.de> (drawing template mode)
 * @license     http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* global TemplateGuard */

var Sketch = {
    /** TinyMCE editor the sketch was opened from. */
    editor: null,
    /** Strings passed in by amd/src/embed.js. */
    strings: {},
    /** Target image in the editor (null for a new sketch). */
    target: null,
    /** Module tiny_sketch/template, loaded from the parent window. */
    template: null,
    /** Whether the target is a drawing template. */
    templateMode: false,
    /** Whether the target image is loaded, so that the mode is known and the buttons may be used. */
    ready: false,
    /** Whether the drawing is being inserted (prevents inserting it twice). */
    busy: false,
    /** Id of the protected template layer in miniPaint. */
    templateLayerId: null,
    /** The template as PNG data URI and its size. */
    background: null,
    width: 0,
    height: 0,
};

/**
 * miniPaint tools that only work on raster (image) layers. Pencil, brush and shapes create vector
 * layers, so in template mode the drawing is merged into one raster layer when one of these
 * tools is chosen (decision 2026-12-01: erase like on paper).
 */
var RASTER_ERASE_TOOLS = ['erase', 'magic_erase'];

/**
 * Menu entries that change the whole canvas or all layers (top menu => entries). The guard
 * blocks them in template mode anyway; they are hidden so that students are not offered
 * functions that cannot work there. Matched by the English names of the bundled
 * miniPaint menu; if miniPaint is switched to another language they stay visible but blocked.
 * The crop tool is hidden via CSS (.sketch-template-mode in sketch.css).
 */
var TEMPLATE_HIDDEN_MENU_ITEMS = {
    'File': ['New'],
    'Image': ['Canvas Size', 'Trim', 'Resize', 'Rotate', 'Flip', 'Translate'],
    'Layer': ['Flatten Image'],
};

/**
 * Get a string passed in by the editor, with an English fallback.
 *
 * @param {string} key
 * @param {string} fallback
 * @returns {string}
 */
function sketchString(key, fallback) {
    return Sketch.strings[key] || fallback;
}

/**
 * Read editor id and strings from the iframe element (see templates/sketch_iframe.mustache).
 * Without editor id (old template), fall back to the active editor like upstream.
 */
function readFrameData() {
    var frame = window.frameElement;
    var data = (frame && frame.dataset) || {};
    var tiny = window.parent.tinymce || window.parent.tinyMCE;
    Sketch.editor = (data.editorid && tiny.get(data.editorid)) || tiny.activeEditor;
    try {
        Sketch.strings = JSON.parse(data.strings || '{}');
    } catch (e) {
        Sketch.strings = {};
    }
}

/**
 * Close the Moodle modal containing this iframe.
 */
function closeDialog() {
    var modal = window.frameElement ? $(window.frameElement).closest('.modal') : $();
    if (!modal.length) {
        modal = $(window.parent.document).find('.modal');
    }
    modal.find('.close, .btn-close').click();
}

/**
 * Show a message in the parent page and close the sketch.
 *
 * @param {string} message
 */
function alertAndClose(message) {
    window.parent.require(['core/notification'], function(Notification) {
        Notification.alert('', message);
    });
    closeDialog();
}

/**
 * Show a short notice inside the sketch (e.g. "template is protected").
 *
 * @param {string} message
 */
function showNotice(message) {
    var notice = $('#sketch_notice');
    notice.text(message).stop(true, true).fadeIn(150);
    clearTimeout(showNotice.timer);
    showNotice.timer = setTimeout(function() {
        notice.fadeOut(300);
    }, 2500);
}

/**
 * Load the module tiny_sketch/template from the parent window (Moodle's RequireJS).
 *
 * @returns {Promise}
 */
function loadTemplateModule() {
    return new Promise(function(resolve, reject) {
        window.parent.require(['tiny_sketch/template'], resolve, reject);
    });
}

/**
 * Find the image to work on.
 *
 * 1. The selected image. 2. Otherwise the only drawing template in the editor.
 * 3. Several templates: the user has to select one. 4. Otherwise a new sketch.
 *
 * @returns {{img: (HTMLImageElement|null), error: (string|undefined)}}
 */
function resolveTarget() {
    var selected = Sketch.editor.selection.getNode();
    if (selected && selected.nodeName === 'IMG') {
        return {img: selected};
    }
    var templates = Sketch.template.findTemplates(Sketch.editor);
    if (templates.length === 1) {
        return {img: templates[0]};
    }
    if (templates.length > 1) {
        return {img: null, error: 'template:multiple'};
    }
    return {img: null};
}

/**
 * Load an image and make sure its pixels can be read (canvas not tainted).
 *
 * @param {string} src
 * @returns {Promise<HTMLImageElement>}
 */
function loadReadableImage(src) {
    return new Promise(function(resolve, reject) {
        var image = new Image();
        if (src.indexOf('data:') !== 0) {
            // Required to read pixels of images from other origins; same-origin files are unaffected.
            image.crossOrigin = 'anonymous';
        }
        image.onload = function() {
            try {
                var canvas = document.createElement('canvas');
                canvas.width = 1;
                canvas.height = 1;
                var ctx = canvas.getContext('2d');
                ctx.drawImage(image, 0, 0);
                ctx.getImageData(0, 0, 1, 1);
                resolve(image);
            } catch (e) {
                reject(e);
            }
        };
        image.onerror = reject;
        image.src = src;
    });
}

/**
 * Convert an image to a PNG data URI in its natural size.
 *
 * @param {HTMLImageElement} image
 * @returns {string}
 */
function imageToPng(image) {
    var canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas.toDataURL('image/png');
}

/**
 * Insert an image as layer.
 *
 * @param {HTMLImageElement} image
 * @param {string} name
 * @returns {Promise}
 */
function insertImageLayer(image, name) {
    return window.Layers.insert({
        name: name,
        type: 'image',
        data: image,
        width: image.naturalWidth,
        height: image.naturalHeight,
        width_original: image.naturalWidth,
        height_original: image.naturalHeight,
    });
}

/**
 * Open a drawing template: template as protected bottom layer, previous drawing above it, new
 * empty drawing layer on top.
 *
 * @param {HTMLImageElement} img Target image in the editor
 * @returns {Promise}
 */
async function openTemplate(img) {
    var T = Sketch.template;
    if (!T.getState(img).valid) {
        throw new Error('Invalid drawing template attributes');
    }

    var source = T.getTemplateSource(img);
    var templateImage = await loadReadableImage(source);
    Sketch.background = source.indexOf('data:image/png;base64,') === 0 ? source : imageToPng(templateImage);
    Sketch.width = templateImage.naturalWidth;
    Sketch.height = templateImage.naturalHeight;

    var overlay = T.getOverlay(img);
    var overlayImage = null;
    if (overlay) {
        overlayImage = await loadReadableImage(overlay);
        if (overlayImage.naturalWidth !== Sketch.width || overlayImage.naturalHeight !== Sketch.height) {
            throw new Error('Drawing and template differ in size');
        }
    }

    // As only image, miniPaint replaces the empty start layer with the template and sizes the
    // canvas exactly to it, so the template is the bottom layer.
    await insertImageLayer(templateImage, sketchString('template:bglayer', 'Template'));
    Sketch.templateLayerId = window.AppConfig.layer.id;
    if (overlayImage) {
        await insertImageLayer(overlayImage, sketchString('template:drawinglayer', 'Drawing'));
    }
    await window.Layers.insert({});

    TemplateGuard.resetHistory();
    TemplateGuard.enable(Sketch.templateLayerId, function() {
        showNotice(sketchString('template:protected', 'The template is protected and cannot be changed.'));
    }, function(action) {
        // Switching to the eraser: make the whole drawing erasable.
        if (action.action_id === 'activate_tool' && RASTER_ERASE_TOOLS.indexOf(action.key) !== -1) {
            return mergeDrawingLayers();
        }
        return null;
    });
    Sketch.templateMode = true;
    $('.sketchdiscard').text(sketchString('template:discard', 'Discard drawing')).show();
    hideTemplateFunctions();

    // miniPaint may start with the eraser still selected.
    if (window.AppConfig.TOOL && RASTER_ERASE_TOOLS.indexOf(window.AppConfig.TOOL.name) !== -1) {
        await mergeDrawingLayers();
        TemplateGuard.resetHistory();
    }
}

/**
 * Hide the entries of one opened menu dropdown that are listed in TEMPLATE_HIDDEN_MENU_ITEMS.
 *
 * @param {HTMLElement} dropdown
 */
function hideTemplateMenuItems(dropdown) {
    var labelId = dropdown.getAttribute('aria-labelledby');
    var label = labelId ? document.getElementById(labelId) : null;
    var hidden = label ? TEMPLATE_HIDDEN_MENU_ITEMS[label.textContent.trim()] : null;
    if (!hidden) {
        return;
    }
    $(dropdown).children('li').each(function() {
        var name = $(this).find('.name .trn').first().text().trim() || $(this).find('.name').first().text().trim();
        if (hidden.indexOf(name.replace(/\s*\.\.\.\s*$/, '')) !== -1) {
            this.style.display = 'none';
        }
    });
}

/**
 * Hide tools and menu entries that cannot work in template mode.
 * miniPaint renders menu dropdowns only when they are opened, so the menu is observed.
 */
function hideTemplateFunctions() {
    document.body.classList.add('sketch-template-mode');
    var menu = document.getElementById('main_menu');
    if (!menu || !window.MutationObserver) {
        return;
    }
    new MutationObserver(function() {
        $(menu).find('.menu_dropdown').each(function() {
            hideTemplateMenuItems(this);
        });
    }).observe(menu, {childList: true, subtree: true});
}

/**
 * Merge all visible own layers (not the template) into one raster layer "Drawing".
 *
 * The eraser only works on raster layers, while pencil, brush and shapes create vector layers.
 * After merging, the eraser works on the whole drawing. The steps stay in the undo history.
 *
 * @returns {Promise}
 */
async function mergeDrawingLayers() {
    var own = window.AppConfig.layers.filter(function(layer) {
        return !TemplateGuard.isTemplateLayer(layer.id) && layer.visible;
    });
    if (own.length === 1 && own[0].type === 'image') {
        // Already a single raster layer.
        return;
    }
    var merged = await loadReadableImage(renderLayers(true).toDataURL('image/png'));
    // Inserted on top and selected by miniPaint, then the merged layers are removed.
    await insertImageLayer(merged, sketchString('template:drawinglayer', 'Drawing'));
    var mergedId = window.AppConfig.layer.id;
    for (var i = 0; i < own.length; i++) {
        await window.Layers.delete(own[i].id, true);
    }
    if (window.AppConfig.layer.id !== mergedId) {
        await window.Layers.select(mergedId);
    }
}

/**
 * Render all visible layers, or all except the template, at template size.
 *
 * @param {boolean} withoutTemplate
 * @returns {HTMLCanvasElement}
 */
function renderLayers(withoutTemplate) {
    var canvas = document.createElement('canvas');
    canvas.width = Sketch.width;
    canvas.height = Sketch.height;
    var layer = window.Layers.get_layer(Sketch.templateLayerId);
    var visible = layer.visible;
    if (withoutTemplate) {
        // Direct property change for rendering only, not an action (no history, no guard).
        layer.visible = false;
    }
    try {
        window.Layers.convert_layers_to_canvas(canvas.getContext('2d'));
    } finally {
        layer.visible = visible;
    }
    return canvas;
}

/**
 * Whether a canvas is fully transparent.
 *
 * @param {HTMLCanvasElement} canvas
 * @returns {boolean}
 */
function isCanvasEmpty(canvas) {
    var data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (var i = 3; i < data.length; i += 4) {
        if (data[i] !== 0) {
            return false;
        }
    }
    return true;
}

/**
 * Replace the template image with the combined picture and store the drawing alone.
 *
 * @returns {Promise}
 */
async function applyTemplateDrawing() {
    var composite;
    var overlay;
    try {
        composite = renderLayers(false).toDataURL('image/png');
        var drawing = renderLayers(true);
        overlay = isCanvasEmpty(drawing) ? null : drawing.toDataURL('image/png');
    } catch (e) {
        alertAndClose(sketchString('template:toolarge', 'The drawing is too large to be saved.'));
        return;
    }
    try {
        await Sketch.template.applyDrawing(Sketch.editor, Sketch.target, {
            composite: composite,
            overlay: overlay,
            background: Sketch.background,
        });
    } catch (e) {
        // The upload failed. The sketch stays open, so the drawing is not lost and can be inserted again.
        window.console.error(e);
        setBusy(false);
        showNotice(sketchString('template:savefailed', 'The drawing could not be uploaded. Please try again.'));
        return;
    }
    closeDialog();
}

/**
 * Remove all drawing layers, keep only the template and one empty drawing layer.
 * The answer only changes when the result is inserted.
 *
 * @returns {Promise}
 */
async function discardDrawing() {
    if (!window.confirm(sketchString('template:discardconfirm', 'Discard your drawing and keep only the template?'))) {
        return;
    }
    var ids = window.AppConfig.layers.filter(function(layer) {
        return !TemplateGuard.isTemplateLayer(layer.id);
    }).map(function(layer) {
        return layer.id;
    });
    for (var i = 0; i < ids.length; i++) {
        // When the last drawing layer is gone, the guard inserts a new empty one (L1).
        await window.Layers.delete(ids[i], true);
    }
    TemplateGuard.resetHistory();
}

/**
 * Upstream: insert the canvas as new image (replaces a selected image) into the editor.
 */
function insertSketch() {
    var editor = Sketch.editor;
    var id = Date.now();
    var dataURI = $('#canvas_minipaint')[0].toDataURL();
    editor.execCommand('mceInsertContent', 0, '<img id="' + id + '" src="' + dataURI + '" />');

    setTimeout(function() {
        // Check if force image alt text popup is enabled.
        if (editor.options.get("tiny_sketch/plugin:data").params.forceaccessibility == '1') {
            // Check if media plugin is enabled.
            if (editor.hasPlugin("tiny_media/plugin")) {
                var code = `
                    function sketch_accessbility_open() {
                        var editor = tinyMCE.get(${JSON.stringify(editor.id)});
                        editor.selection.select(jQuery(editor.iframeElement).contents().find("img#" + "` + id + `")[0], true);
                        jQuery(editor.container).find("button[title='Image']").trigger("click");
                        setTimeout(function () {
                            jQuery(".tox-pop").remove();
                        }, 200);
                    }
                `;
                $("#sketch_accessbility_script", top.document).remove();
                $("body", top.document).append($("<script />", {
                    id: "sketch_accessbility_script",
                    html: code,
                }));
                window.parent.sketch_accessbility_open();
            }
        }
        closeDialog();
    }, 200);
}

/**
 * Enable or disable the buttons "Insert Sketch" and "Discard drawing".
 *
 * @param {boolean} enabled
 */
function setButtonsEnabled(enabled) {
    $('.sketchsubmit, .sketchdiscard').prop('disabled', !enabled);
}

/**
 * Mark the sketch as busy (inserting or discarding) or idle again.
 *
 * @param {boolean} busy
 */
function setBusy(busy) {
    Sketch.busy = busy;
    setButtonsEnabled(!busy);
}

/**
 * The target image is loaded: only now is the mode known, so only now may the buttons be used.
 */
function setReady() {
    Sketch.ready = true;
    setBusy(false);
}

/**
 * Open the target image: a drawing template in template mode, otherwise like upstream.
 *
 * @returns {Promise<boolean>} Whether the sketch is open (false: the dialog is being closed)
 */
function openTarget() {
    var target = resolveTarget();
    if (target.error) {
        alertAndClose(sketchString(target.error, 'Please select the image you want to draw on.'));
        return Promise.resolve(false);
    }
    Sketch.target = target.img;
    if (target.img && Sketch.template.isTemplate(target.img)) {
        return openTemplate(target.img).then(function() {
            return true;
        }, function() {
            alertAndClose(sketchString('template:loaderror', 'The drawing template could not be loaded.'));
            return false;
        });
    }
    open_image(target.img || undefined);
    return Promise.resolve(true);
}

/**
 * On page load, see if an image is selected and load it.
 * If no image is selected, load the testimage.png.
 */
$(document).ready(function() {
    // The buttons are disabled in sketch.html until the target image is loaded.
    setTimeout(function() {
        readFrameData();
        $('.sketchsubmit').text(sketchString('insert', 'Insert Sketch'));
        $(".tox-pop", top.document).remove();

        $('.sketchsubmit').click(function(e) {
            e.preventDefault();
            if (!Sketch.ready || Sketch.busy) {
                return;
            }
            setBusy(true);
            if (Sketch.templateMode) {
                applyTemplateDrawing();
            } else {
                insertSketch();
            }
        });
        $('.sketchdiscard').click(function(e) {
            e.preventDefault();
            if (!Sketch.ready || Sketch.busy) {
                return;
            }
            setBusy(true);
            discardDrawing().then(function() {
                setBusy(false);
            }, function(error) {
                window.console.error(error);
                setBusy(false);
            });
        });

        loadTemplateModule().then(function(Template) {
            Sketch.template = Template;
            return openTarget();
        }, function() {
            // Template module not available: unchanged upstream behaviour.
            var selected = Sketch.editor.selection.getNode();
            open_image(selected && selected.tagName == "IMG" ? selected : undefined);
            return true;
        }).then(function(opened) {
            if (opened) {
                setReady();
            }
        }).catch(function(error) {
            window.console.error(error);
            alertAndClose(sketchString('openerror', 'The sketch could not be opened.'));
        });
    }, 200);
});

/**
 * Open image in Minipaint.
 *
 * @param {string|image} image image or image id
 */
function open_image(image){
	if(image == undefined)
		image = document.getElementById('testImage');
	if(typeof image == 'string'){
		image = document.getElementById(image);
	}
	var Layers = window.parent.document.getElementById('tinymce_sketch-iframe').contentWindow.Layers;
	var name = image.src.replace(/^.*[\\\/]/, '');
	var new_layer = {
		name: name,
		type: 'image',
		data: image,
		width: image.naturalWidth || image.width,
		height: image.naturalHeight || image.height,
		width_original: image.naturalWidth || image.width,
		height_original: image.naturalHeight || image.height,
	};
	Layers.insert(new_layer);
}
