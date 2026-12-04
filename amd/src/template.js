// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

/**
 * Drawing template operations on images in the editor.
 *
 * A drawing template is an image marked by a teacher. When students draw on it, the image
 * shows the combined picture (template + drawing) in its src, while the template and the
 * drawing alone are kept as PNG data URIs in data attributes of the same image. Moodle only
 * displays src (HTMLPurifier strips the data attributes), the editor keeps them for re-editing.
 *
 * All attribute changes go through this module, so that the HTML format is implemented in a
 * single place. It is used by the editor commands and by the sketch iframe
 * (miniPaint/sketch.js loads it via the parent window's require()).
 *
 * @module      tiny_sketch/template
 * @copyright   2026 Dennis Pfahl, ssystems GmbH <dpfahl@ssystems.de>
 * @license     http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {getCanUpload} from 'tiny_sketch/options';

/** Marker set by teachers: the image is a drawing template. */
export const ATTR_TEMPLATE = 'data-sketch-template';
/** The template alone as PNG data URI, set when a drawing is applied for the first time. */
export const ATTR_BACKGROUND = 'data-sketch-bg';
/** The drawing without the template as transparent PNG data URI. */
export const ATTR_OVERLAY = 'data-sketch-overlay';

/** Normal image, not a drawing template. */
export const STATE_NONE = 'none';
/** Drawing template without drawing (new or reset). */
export const STATE_TEMPLATE = 'template';
/** Drawing template with a drawing applied. */
export const STATE_DRAWN = 'drawn';

const PNG_DATA_URI_PREFIX = 'data:image/png;base64,';

/**
 * Whether the value is a PNG data URI (only these are accepted in the data attributes).
 *
 * @param {string|null} value
 * @returns {boolean}
 */
const isPngDataUri = (value) => typeof value === 'string' && value.startsWith(PNG_DATA_URI_PREFIX);

/**
 * Whether the node is an image element.
 *
 * @param {Node|null} node
 * @returns {boolean}
 */
export const isImage = (node) => !!node && node.nodeName === 'IMG';

/**
 * Whether the node is an image marked as drawing template.
 *
 * @param {Node|null} node
 * @returns {boolean}
 */
export const isTemplate = (node) => isImage(node) && node.getAttribute(ATTR_TEMPLATE) === '1';

/**
 * Get the template state of an image and whether its attributes are consistent.
 *
 * Validation rules: background and overlay must be PNG data URIs, and an overlay requires a
 * background. Equal pixel dimensions of both are checked when they are loaded in the iframe.
 *
 * @param {HTMLImageElement} img
 * @returns {{state: string, valid: boolean}}
 */
export const getState = (img) => {
    if (!isTemplate(img)) {
        return {state: STATE_NONE, valid: true};
    }
    const background = img.getAttribute(ATTR_BACKGROUND);
    const overlay = img.getAttribute(ATTR_OVERLAY);
    const backgroundValid = background === null || isPngDataUri(background);
    const overlayValid = overlay === null || (isPngDataUri(overlay) && background !== null);
    return {
        state: overlay === null ? STATE_TEMPLATE : STATE_DRAWN,
        valid: backgroundValid && overlayValid,
    };
};

/**
 * Get the source of the template image: the stored background, otherwise the image itself.
 *
 * @param {HTMLImageElement} img
 * @returns {string}
 */
export const getTemplateSource = (img) => img.getAttribute(ATTR_BACKGROUND) || img.getAttribute('src');

/**
 * Get the stored drawing (overlay) of an image, if any.
 *
 * @param {HTMLImageElement} img
 * @returns {string|null}
 */
export const getOverlay = (img) => img.getAttribute(ATTR_OVERLAY);

/**
 * Find all drawing template images in the editor content.
 *
 * @param {TinyMCE} editor
 * @returns {HTMLImageElement[]}
 */
export const findTemplates = (editor) => [...editor.getBody().querySelectorAll(`img[${ATTR_TEMPLATE}="1"]`)];

/**
 * Run a change as one undo step and let the editor (and quiz autosave) know about it.
 *
 * @param {TinyMCE} editor
 * @param {Function} callback
 */
const change = (editor, callback) => {
    editor.undoManager.transact(callback);
    editor.setDirty(true);
    editor.nodeChanged();
};

/**
 * Set the image source, keeping TinyMCE's internal copy in sync.
 *
 * @param {TinyMCE} editor
 * @param {HTMLImageElement} img
 * @param {string} src
 */
const setSource = (editor, img, src) => {
    editor.dom.setAttribs(img, {'src': src, 'data-mce-src': src});
};

/**
 * Upload new data URI images in editors with a file area.
 *
 * The combined image must become a file: Moodle does not display data URIs in reviews.
 *
 * @param {TinyMCE} editor
 * @returns {Promise}
 */
const uploadIfPossible = (editor) => (getCanUpload(editor) ? editor.uploadImages() : Promise.resolve());

/**
 * Mark an image as drawing template (teachers only, see classes/plugininfo.php).
 *
 * @param {TinyMCE} editor
 * @param {HTMLImageElement} img
 */
export const markTemplate = (editor, img) => {
    change(editor, () => editor.dom.setAttrib(img, ATTR_TEMPLATE, '1'));
};

/**
 * Remove the drawing template marker; a drawn image falls back to its template.
 *
 * @param {TinyMCE} editor
 * @param {HTMLImageElement} img
 * @returns {Promise} Resolves when the template image has been uploaded (if possible)
 */
export const unmarkTemplate = (editor, img) => {
    change(editor, () => {
        const background = img.getAttribute(ATTR_BACKGROUND);
        if (background) {
            setSource(editor, img, background);
        }
        [ATTR_TEMPLATE, ATTR_BACKGROUND, ATTR_OVERLAY].forEach((name) => editor.dom.setAttrib(img, name, null));
    });
    return uploadIfPossible(editor);
};

/**
 * Replace a template image by the combined drawing and store template and drawing alone.
 *
 * @param {TinyMCE} editor
 * @param {HTMLImageElement} img
 * @param {Object} data
 * @param {string} data.composite Template and drawing as PNG data URI (becomes the src)
 * @param {string|null} data.overlay Drawing without template as PNG data URI, null if empty
 * @param {string} data.background Template as PNG data URI (only stored if not yet present)
 * @returns {Promise} Resolves when the combined image has been uploaded (if possible)
 */
export const applyDrawing = (editor, img, {composite, overlay, background}) => {
    change(editor, () => {
        setSource(editor, img, composite);
        editor.dom.setAttrib(img, ATTR_TEMPLATE, '1');
        if (!img.getAttribute(ATTR_BACKGROUND)) {
            editor.dom.setAttrib(img, ATTR_BACKGROUND, background);
        }
        editor.dom.setAttrib(img, ATTR_OVERLAY, overlay || null);
    });
    return uploadIfPossible(editor);
};

/**
 * Reset a drawn image to its template (removes the drawing).
 *
 * @param {TinyMCE} editor
 * @param {HTMLImageElement} img
 * @returns {Promise} Resolves when the template image has been uploaded (if possible)
 */
export const resetToTemplate = (editor, img) => {
    const background = img.getAttribute(ATTR_BACKGROUND);
    if (!background) {
        return Promise.resolve();
    }
    change(editor, () => {
        setSource(editor, img, background);
        editor.dom.setAttrib(img, ATTR_OVERLAY, null);
    });
    return uploadIfPossible(editor);
};
