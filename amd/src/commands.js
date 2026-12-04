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
 * Tiny Sketch commands.
 *
 * @module      tiny_sketch/commands
 * @copyright   2023 Matt Davidson <davidso1@rose-hulman.com>
 * @copyright   2026 Dennis Pfahl, ssystems GmbH <dpfahl@ssystems.de> (drawing template menu items and protection)
 * @license     http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {getString, getStrings} from 'core/str';
import {exception as displayException, saveCancelPromise} from 'core/notification';
import uploadFile from 'editor_tiny/uploader';
import {getButtonImage} from 'editor_tiny/utils';
import {component, buttonName, icon} from 'tiny_sketch/common';
import {SketchEmbed} from 'tiny_sketch/embed';
import {getCanMarkTemplate, getCanUpload} from 'tiny_sketch/options';
import {protect} from 'tiny_sketch/protection';
import * as Template from 'tiny_sketch/template';

/** Context menu items for drawing templates. */
const markItemName = `${component}/marktemplate`;
const unmarkItemName = `${component}/unmarktemplate`;
const resetItemName = `${component}/resettemplate`;

/** Visible frame for marked images, only inside the editor of users who may mark templates. */
const templateStyle = `img[${Template.ATTR_TEMPLATE}="1"] {outline: 3px dashed #0f6cbf; outline-offset: 2px;}`;

export const getSetup = async() => {
    const isImage = (node) => node.nodeName.toLowerCase() === 'img';

    const [
        buttonText,
        buttonImage,
        [markText, unmarkText, resetText, resetConfirmText, guardText, guardSourceText],
    ] = await Promise.all([
        getString('pluginname', component),
        getButtonImage('icon', component),
        getStrings([
            'template:mark',
            'template:unmark',
            'template:reset',
            'template:resetconfirm',
            'template:guard',
            'template:guardsource',
        ].map((key) => ({key, component}))),
    ]);

    const handleSketchAction = (editor) => {
        const sketchImage = new SketchEmbed(editor);
        sketchImage.displayDialogue();
    };

    /**
     * Ask for confirmation and reset a drawn image to its template.
     *
     * @param {TinyMCE} editor
     * @param {HTMLImageElement} img
     */
    const handleResetAction = async(editor, img) => {
        try {
            await saveCancelPromise(resetText, resetConfirmText, resetText);
        } catch (cancelled) {
            // The promise is only rejected when the user cancels.
            return;
        }
        try {
            await Template.resetToTemplate(editor, img);
        } catch (error) {
            displayException(error);
        }
    };

    // Note: The function returned here must be synchronous and cannot use promises.
    // All promises must be resolved prior to returning the function.
    return (editor) => {
        // Decided on the server (classes/plugininfo.php): drawing needs a file area, marking needs
        // the permission to edit questions.
        const canUpload = getCanUpload(editor);
        const canMarkTemplate = getCanMarkTemplate(editor);

        // Register the Icon.
        editor.ui.registry.addIcon(icon, buttonImage.html);

        if (canUpload) {
            // Upload images into the draft area of this editor, not of the active one: with several
            // essay questions on one page the drawing must stay in its own answer.
            // TinyMCE creates its uploader on the first upload, so setting the option here is in time.
            editor.options.set('images_upload_handler', (blobInfo, progress) => uploadFile(
                editor,
                'image',
                blobInfo.blob(),
                'sketch.png',
                progress
            ));

            // Register the Menu Button as a toggle.
            // This means that when highlighted over an existing image element it will show as toggled on.
            editor.ui.registry.addToggleButton(buttonName, {
                icon,
                tooltip: buttonText,
                onAction: () => handleSketchAction(editor),
                onSetup: api => {
                    return editor.selection.selectorChangedWithUnbind(
                        'img:not([data-mce-object]):not([data-mce-placeholder]),figure.image',
                        api.setActive
                    ).unbind;
                }
            });

            // Add the Sketch Menu Item.
            // This allows it to be added to a standard menu, or a context menu.
            editor.ui.registry.addMenuItem(buttonName, {
                icon,
                text: buttonText,
                onAction: () => handleSketchAction(editor),
            });

            editor.ui.registry.addContextToolbar(buttonName, {
                predicate: isImage,
                items: buttonName,
                position: 'node',
                scope: 'node'
            });

            // Students reset a drawn image to its template.
            editor.ui.registry.addMenuItem(resetItemName, {
                icon,
                text: resetText,
                onAction: () => handleResetAction(editor, editor.selection.getNode()),
            });
        }

        if (canMarkTemplate) {
            // Teachers mark images as drawing templates. Never registered for students.
            editor.ui.registry.addMenuItem(markItemName, {
                icon,
                text: markText,
                onAction: () => Template.markTemplate(editor, editor.selection.getNode()),
            });
            editor.ui.registry.addMenuItem(unmarkItemName, {
                icon,
                text: unmarkText,
                onAction: () => Template.unmarkTemplate(editor, editor.selection.getNode()).catch(displayException),
            });
            editor.on('init', () => editor.dom.addStyle(templateStyle));
        } else {
            // Everybody else (students) must not delete, move or change templates in the editor.
            protect(editor, {guard: guardText, guardsource: guardSourceText});
        }

        // The context menu shows the template entries that fit the state of the clicked image.
        editor.ui.registry.addContextMenu(buttonName, {
            update: (element) => {
                if (!Template.isImage(element)) {
                    return '';
                }
                const {state} = Template.getState(element);
                const items = [];
                if (canMarkTemplate) {
                    items.push(state === Template.STATE_NONE ? markItemName : unmarkItemName);
                }
                if (canUpload && state === Template.STATE_DRAWN) {
                    items.push(resetItemName);
                }
                return items.join(' ');
            },
        });
    };
};
