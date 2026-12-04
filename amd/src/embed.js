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
 * Tiny Sketch plugin Embed class for Moodle.
 *
 * @module      tiny_sketch/embed
 * @copyright   2023 Matt Davidson <davidso1@rose-hulman.com>
 * @license     http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {getString, getStrings} from 'core/str';
import * as ModalEvents from 'core/modal_events';
import Templates from 'core/templates';
import Modal from 'core/modal';
import Config from 'core/config';

/**
 * Strings needed inside the sketch iframe (static HTML), passed in via data attributes.
 */
const IFRAME_STRINGS = [
    'insert',
    'openerror',
    'template:bglayer',
    'template:discard',
    'template:discardconfirm',
    'template:drawinglayer',
    'template:loaderror',
    'template:multiple',
    'template:protected',
    'template:savefailed',
    'template:toolarge',
];

/**
 * Load the iframe strings as object key => text.
 *
 * @returns {Promise<Object>}
 */
const getIframeStrings = () => getStrings(IFRAME_STRINGS.map((key) => ({key, component: 'tiny_sketch'})))
    .then((values) => Object.fromEntries(IFRAME_STRINGS.map((key, index) => [key, values[index]])));

export const SketchEmbed = class {
    editor = null;
    canShowFilePicker = false;

    /**
     * @property {Object} The names of the alignment options.
     */
    helpStrings = null;

    /**
     * @property {boolean} Indicate that the user is updating the media or not.
     */
    isUpdating = false;

    constructor(editor) {
        this.editor = editor;
    }

    async displayDialogue() {
        Modal.create({
            title: getString('sketchtitle', 'tiny_sketch'),
            // The iframe gets the id of this editor, so that the drawing ends up in the editor it was
            // opened from (several essay questions on one page), and its strings.
            body: getIframeStrings().then((strings) => Templates.render('tiny_sketch/sketch_iframe', {
                src: this.getIframeURL(),
                editorid: this.editor.id,
                strings: JSON.stringify(strings),
            })),
        }).then(modal => {
            modal.getRoot().on(ModalEvents.hidden, () => {
                modal.destroy();
            });

            modal.getRoot().on(ModalEvents.shown, () => {
                const modalElement = modal.getRoot().get(0);
                const dialog = modalElement.querySelector('.modal-dialog');
                const content = modalElement.querySelector('.modal-content');
                const body = modalElement.querySelector('.modal-body');

                dialog.style.cssText = "max-width: unset;width:100%;height:100vh;margin:0;padding:0;";
                content.style.cssText = "max-height: unset;height:100vh;";
                body.style.cssText = "padding:0";
            });
            modal.show();
            return modal;
        }).catch((error) => {
            return error;
        });
    }

    getIframeURL = () => {
        const url = new URL(`${Config.wwwroot}/lib/editor/tiny/plugins/sketch/miniPaint/sketch.html`);
        // The iframe files are static and served without cache headers. The JS revision changes with
        // every upgrade or cache purge; sketch.html loads its scripts with it, so browsers do not mix
        // new plugin code with outdated cached copies. Without JS caching: always fresh.
        const rev = parseInt(Config.jsrev, 10);
        url.searchParams.set('rev', rev > 0 ? rev : Date.now());
        return url.toString();
    };
};
