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

import {pluginName} from 'tiny_sketch/common';
import {getPluginOptionName} from 'editor_tiny/options';

const dataName = getPluginOptionName(pluginName, 'data');

export const register = (editor) => {
    const registerOption = editor.options.register;

    registerOption(dataName, {
        processor: 'object',
    });
};

/**
 * Whether accessibility is forced.
 *
 * @param {TinyMCE} editor
 * @returns {boolean}
 */
export const getData = (editor) => editor.options.get(dataName);

/**
 * Get the parameters the server computed for this editor (see classes/plugininfo.php).
 *
 * @param {TinyMCE} editor
 * @returns {Object}
 */
const getParams = (editor) => getData(editor)?.params ?? {};

/**
 * Whether the editor has a file area, i.e. drawings can be inserted and uploaded (drawing mode).
 *
 * @param {TinyMCE} editor
 * @returns {boolean}
 */
export const getCanUpload = (editor) => getParams(editor).canupload === true;

/**
 * Whether the server allows the current user to mark images as drawing templates.
 *
 * @param {TinyMCE} editor
 * @returns {boolean}
 */
export const getCanMarkTemplate = (editor) => getParams(editor).canmarktemplate === true;
