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
 * Tiny Sketch configuration.
 *
 * @module      tiny_sketch/configuration
 * @copyright   2023 Matt Davidson <davidso1@rose-hulman.com>
 * @license     http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import {buttonName, pluginName} from 'tiny_sketch/common';
import {addContextmenuItem} from 'editor_tiny/utils';

/**
 * Get the parameters the server computed for this editor (classes/plugininfo.php).
 *
 * @param {Object} options Editor options as passed to configure()
 * @returns {Object}
 */
const getServerParams = (options) => options?.plugins?.[pluginName]?.config?.data?.params ?? {};

const configureMenu = (menu) => {
    // Add the Sketch icon to the end of the Tools menu.
    menu.tools.items += ` ${buttonName}`;

    return menu;
};

const configureToolbar = (toolbar) => {
    // The toolbar contains an array of named sections.
    // The Moodle integration ensures that there is a section called 'content'.

    return toolbar.map((section) => {
        if (section.name === 'content') {
            // Insert the image, and embed, buttons at the start of it.
            section.items.unshift(buttonName);
        }
        return section;
    });
};

export const configure = (instanceConfig, options) => {
    // Template marking mode: editor without file area, e.g. the essay response template.
    // Only the context menu entries are added. No sketch button and no upload handler.
    // Automatic uploads are switched off: without a file area they always fail, and the core
    // uploader then keeps the form's submit buttons disabled, so a question with a pasted template
    // image could not be saved. The image stays a data URI in the template and becomes a file in
    // the students' answer editor.
    if (getServerParams(options).canupload !== true) {
        return {
            contextmenu: addContextmenuItem(instanceConfig.contextmenu, buttonName),
            // eslint-disable-next-line camelcase
            automatic_uploads: false,
        };
    }

    // Update the instance configuration to add the Sketch menu option to the menus and toolbars.
    // The upload handler is set per editor in commands.js: here the editor does not exist
    // yet, and the previous handler uploaded into the draft area of the active editor instead.
    return {
        contextmenu: addContextmenuItem(instanceConfig.contextmenu, buttonName),
        menu: configureMenu(instanceConfig.menu),
        toolbar: configureToolbar(instanceConfig.toolbar),

        // eslint-disable-next-line camelcase
        images_reuse_filename: true,
    };
};
