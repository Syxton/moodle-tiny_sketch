<?php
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
 * Tiny Sketch plugin.
 *
 * @package    tiny_sketch
 * @copyright  2023 Matt Davidson <davidso1@rose-hulman.com>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

namespace tiny_sketch;

use context;
use context_system;
use editor_tiny\editor;
use editor_tiny\plugin;
use editor_tiny\plugin_with_buttons;
use editor_tiny\plugin_with_configuration;
use editor_tiny\plugin_with_menuitems;

/**
 * Tiny sketch plugin.
 *
 * @package    tiny_sketch
 * @copyright  2023 Matt Davidson <davidso1@rose-hulman.com>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class plugininfo extends plugin implements plugin_with_buttons, plugin_with_configuration, plugin_with_menuitems {
    /**
     * Capabilities that allow marking images as protected drawing templates.
     *
     * Users who may add or edit questions are the authors of essay response templates.
     * Students answering a quiz do not have them in the quiz context.
     */
    private const TEMPLATE_CAPABILITIES = [
        'moodle/question:add',
        'moodle/question:editmine',
        'moodle/question:editall',
    ];

    #[\Override]
    public static function is_enabled(
        context $context,
        array $options,
        array $fpoptions,
        ?editor $editor = null
    ): bool {
        // Never for anonymous users or guests.
        if (!isloggedin() || isguestuser()) {
            return false;
        }

        // Enabled if files are allowed (drawing, unchanged upstream behaviour) or if the user may
        // edit questions (template marking only, e.g. the essay response template editor which
        // has no file area).
        return !empty($options['maxfiles']) || self::can_mark_template($context);
    }

    /**
     * Whether the current user may mark images as protected drawing templates in this context.
     *
     * This is the server-side decision for the marking function; the editor only offers it
     * when this returns true.
     *
     * @param context $context The context that the editor is used within
     * @return bool
     */
    public static function can_mark_template(context $context): bool {
        return has_any_capability(self::TEMPLATE_CAPABILITIES, $context);
    }

    /**
     * Get a list of the buttons provided by this plugin.
     *
     * @return string[]
     */
    public static function get_available_buttons(): array {
        return [
            'tiny_sketch/sketch',
        ];
    }

    /**
     * Get a list of the menu items provided by this plugin.
     *
     * @return string[]
     */
    public static function get_available_menuitems(): array {
        return [
            'tiny_sketch/sketch',
        ];
    }

    /**
     * Get an array of options provided by this plugin.
     *
     * @param context $context The context that the editor is used within
     * @param array $options The options passed in when requesting the editor
     * @param array $fpoptions The filepicker options passed in when requesting the editor
     * @param editor|null $editor The editor instance in which the plugin is initialised
     * @return array
     */
    public static function get_plugin_configuration_for_context(
        context $context,
        array $options,
        array $fpoptions,
        ?editor $editor = null
    ): array {
        $sesskey = sesskey();

        $params = [
            'contextid' => $context->id,
            'sesskey' => $sesskey,
            'forceaccessibility' => get_config('tiny_sketch', 'forceaccessibility'),
            // Drawing mode: the editor has a file area, so the drawing can be uploaded as a file.
            'canupload' => !empty($options['maxfiles']),
            // Template marking mode: decided here on the server, the editor only reflects it.
            'canmarktemplate' => self::can_mark_template($context),
        ];

        $data = [
            'params' => $params,
            'fpoptions' => $fpoptions,
        ];

        return [
            'data' => $data,
            'filepicker' => true,
        ];
    }
}
