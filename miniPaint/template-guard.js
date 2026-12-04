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
 * Protection of the drawing template layer in miniPaint.
 *
 * miniPaint (4.14.1) has no layer lock. All changes to the document run through
 * State.do_action(action), so this guard wraps that method and aborts every action that would
 * change, move, hide, select or delete the template layer, or change the whole canvas.
 *
 * Rule ids used in the comments below and in the reasons of blocked actions:
 * S1 no action on the template layer, S2 no reordering past the template,
 * S3 bundled actions are checked one by one, S4 no new document or canvas size change,
 * S5 loading the template cannot be undone, L1 the template is never the active layer.
 *
 * Re-check this file after every miniPaint update: it relies on action ids and properties of
 * the bundled miniPaint (action_id, layer_id, direction, settings, actions_to_do).
 *
 * @package     tiny_sketch
 * @copyright   2026 Dennis Pfahl, ssystems GmbH <dpfahl@ssystems.de>
 * @license     http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/* exported TemplateGuard */
var TemplateGuard = (function() {
    'use strict';

    /** Id of the protected template layer, null while the guard is inactive. */
    var templateId = null;
    /** The original State.do_action of miniPaint. */
    var originalDoAction = null;
    /** Called with a reason whenever an action was aborted. */
    var onBlocked = function() {};
    /** Called with every completed action, e.g. to prepare tools (see sketch.js). */
    var onAfterAction = function() {};
    /** Whether the after-action processing (L1 correction, after-action callback) is running. */
    var processing = false;
    /** Actions that completed while the processing was running: {action, result}. */
    var deferred = [];

    /**
     * Whether a layer id is the template layer.
     *
     * @param {*} id
     * @returns {boolean}
     */
    function isTemplateLayer(id) {
        return templateId !== null && id !== null && id !== undefined && parseInt(id, 10) === templateId;
    }

    /**
     * Find the rule an action violates, checking bundled sub-actions recursively.
     *
     * @param {Object} action miniPaint action object
     * @returns {string|null} Rule and action id, or null if the action is allowed
     */
    function findViolation(action) {
        if (!action) {
            return null;
        }

        // S1: no action may target the template layer (draw, clear, update, hide, select, delete...).
        if (isTemplateLayer(action.layer_id)) {
            return 'S1 ' + action.action_id;
        }

        // S2: no layer may swap places with the template, so it always stays the bottom layer.
        if (action.action_id === 'reorder_layer') {
            var target = action.direction < 0
                ? window.Layers.find_previous(action.layer_id)
                : window.Layers.find_next(action.layer_id);
            if (target && isTemplateLayer(target.id)) {
                return 'S2 reorder_layer';
            }
        }

        // S4: no new document and no change of the canvas size.
        if (action.action_id === 'reset_layers') {
            return 'S4 reset_layers';
        }
        if (action.action_id === 'update_config' && action.settings &&
                (Object.prototype.hasOwnProperty.call(action.settings, 'WIDTH') ||
                Object.prototype.hasOwnProperty.call(action.settings, 'HEIGHT'))) {
            return 'S4 update_config';
        }

        // S3: bundles (merge, flatten, crop, rotate...) are checked action by action.
        if (Array.isArray(action.actions_to_do)) {
            for (var i = 0; i < action.actions_to_do.length; i++) {
                var violation = findViolation(action.actions_to_do[i]);
                if (violation) {
                    return violation;
                }
            }
        }
        return null;
    }

    /**
     * L1: the template layer must never be the active layer.
     *
     * Some actions select another layer internally (e.g. delete_layer selects the previous one),
     * so the active layer is checked after every action. If no drawing layer is left, a new empty
     * one is inserted.
     *
     * @returns {Promise}
     */
    function ensureDrawingLayerActive() {
        var active = window.AppConfig.layer;
        if (!active || !isTemplateLayer(active.id)) {
            return Promise.resolve();
        }
        var others = window.Layers.get_sorted_layers().filter(function(layer) {
            return !isTemplateLayer(layer.id);
        });
        return others.length ? window.Layers.select(others[0].id) : window.Layers.insert({});
    }

    /**
     * Process one completed action: L1 correction, then the after-action callback.
     *
     * @param {Object} entry {action, result}
     * @returns {Promise}
     */
    function processOne(entry) {
        if (templateId === null) {
            return Promise.resolve();
        }
        return ensureDrawingLayerActive().then(function() {
            return onAfterAction(entry.action, entry.result);
        });
    }

    /**
     * Process a completed action and every action that completes meanwhile.
     *
     * The processing itself starts actions (L1 correction, merging layers), and the user may act
     * while it runs. These actions must not start a second, nested processing, but must not be
     * skipped either: they are queued and processed one after another once the current one is
     * finished, so that L1 is checked after every action.
     *
     * @param {Object} action
     * @param {Object} result
     * @returns {Promise}
     */
    function processAction(action, result) {
        deferred.push({action: action, result: result});
        if (processing) {
            return Promise.resolve();
        }
        processing = true;
        var next = function() {
            return deferred.length ? processOne(deferred.shift()).then(next) : Promise.resolve();
        };
        return next().then(function() {
            processing = false;
        }, function(error) {
            processing = false;
            deferred = [];
            throw error;
        });
    }

    /**
     * Replacement for State.do_action.
     *
     * @param {Object} action
     * @param {Object} options
     * @returns {Promise}
     */
    function guardedDoAction(action, options) {
        var violation = templateId === null ? null : findViolation(action);
        if (violation) {
            onBlocked(violation);
            // Same result object miniPaint returns for actions that abort themselves.
            return Promise.resolve({status: 'aborted', reason: new Error('Drawing template is protected (' + violation + ')')});
        }
        return originalDoAction.call(window.State, action, options).then(function(result) {
            if (templateId === null) {
                return result;
            }
            return processAction(action, result).then(function() {
                return result;
            });
        });
    }

    return {
        /**
         * Start protecting a layer.
         *
         * @param {number} layerId Id of the template layer
         * @param {Function} blockedCallback Called with the violated rule when an action is aborted
         * @param {Function} afterActionCallback Called with each completed action, may return a Promise
         */
        enable: function(layerId, blockedCallback, afterActionCallback) {
            templateId = parseInt(layerId, 10);
            onBlocked = blockedCallback || function() {};
            onAfterAction = afterActionCallback || function() {};
            if (!originalDoAction) {
                originalDoAction = window.State.do_action;
                window.State.do_action = guardedDoAction;
            }
        },

        /**
         * Stop protecting and restore miniPaint's original behaviour.
         */
        disable: function() {
            if (originalDoAction) {
                window.State.do_action = originalDoAction;
                originalDoAction = null;
            }
            templateId = null;
            deferred = [];
        },

        /**
         * S5: forget the undo history, so loading the template can not be undone.
         */
        resetHistory: function() {
            window.State.action_history = [];
            window.State.action_history_index = 0;
        },

        isTemplateLayer: isTemplateLayer,
    };
})();
