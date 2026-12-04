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
 * Protection of drawing templates in the editor.
 *
 * Users who may not mark templates (students, see classes/plugininfo.php) must not delete,
 * move, resize or change a drawing template in the editor: neither with the keyboard, the
 * clipboard, drag and drop, editor commands nor in the source code view. Drawing on a template
 * and resetting it (tiny_sketch/template) change the image directly and are not affected.
 *
 * 1. Prevent: every way to remove or replace content is checked before it runs and blocked if
 *    it would remove a template (keys, beforeinput, cut, drag, commands, inserted content).
 * 2. Source code view: new content of the whole editor is only applied if it still contains
 *    every template unchanged (tiny_html and TinyMCE's code plugin).
 * 3. Backstop: if a template is lost anyway, the change is undone.
 *
 * The protection works in the browser. It prevents accidental and ordinary changes, not
 * deliberate manipulation with developer tools (see README).
 *
 * @module      tiny_sketch/protection
 * @copyright   2026 Dennis Pfahl, ssystems GmbH <dpfahl@ssystems.de>
 * @license     http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

import * as Template from 'tiny_sketch/template';

/** Selector for all drawing templates. */
const TEMPLATE_SELECTOR = `img[${Template.ATTR_TEMPLATE}="1"]`;

/** Editor commands (lower case) that replace the selected content. */
const SELECTION_COMMANDS = [
    'cut',
    'inserthtml',
    'insertimage',
    'inserttext',
    'mceinsertcontent',
    'mceinsertrawhtml',
    'mcereplacecontent',
];

/** Table commands (lower case) that delete or cut rows, columns or the whole table. */
const TABLE_DELETE_COMMANDS = /^mcetable(delete|cut)/;

/** Granularity of the deletion input types, see getInputDeletion(). */
const INPUT_GRANULARITY = {
    Content: 'character',
    Word: 'word',
    SoftLine: 'lineboundary',
    HardLine: 'lineboundary',
};

/**
 * The identity of a template: the stored template image, otherwise the image itself.
 * data-mce-src holds the source as written in the HTML, src may have been converted by the editor.
 *
 * @param {HTMLImageElement} img
 * @returns {string|null}
 */
const getKey = (img) => img.getAttribute(Template.ATTR_BACKGROUND)
    || img.getAttribute('data-mce-src')
    || img.getAttribute('src');

/**
 * Whether a node is a template or contains one.
 *
 * @param {Node|null} node
 * @returns {boolean}
 */
const containsTemplate = (node) => !!node
    && (Template.isTemplate(node) || (typeof node.querySelector === 'function' && !!node.querySelector(TEMPLATE_SELECTOR)));

/**
 * Whether new HTML for the whole editor still contains every current template unchanged.
 *
 * @param {HTMLImageElement[]} templates The templates in the editor
 * @param {string} html
 * @returns {boolean}
 */
const keepsTemplates = (templates, html) => {
    // DOMParser creates an inert document: no scripts run and no images are loaded.
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const available = new Map();
    doc.querySelectorAll(TEMPLATE_SELECTOR).forEach((img) => {
        const key = getKey(img);
        available.set(key, (available.get(key) || 0) + 1);
    });
    return templates.every((img) => {
        const key = getKey(img);
        const count = available.get(key) || 0;
        available.set(key, count - 1);
        return count > 0;
    });
};

/**
 * Get the granularity of a deletion key: Ctrl/Alt delete words, Cmd (macOS) the line.
 *
 * @param {KeyboardEvent} e
 * @returns {string}
 */
const getKeyGranularity = (e) => {
    if (e.ctrlKey || e.altKey) {
        return 'word';
    }
    return e.metaKey ? 'lineboundary' : 'character';
};

/**
 * Whether a key replaces a selection when typed (characters and Enter).
 *
 * @param {KeyboardEvent} e
 * @returns {boolean}
 */
const isTypingKey = (e) => {
    const key = e.key || '';
    return key === 'Enter' || (key.length === 1 && !e.ctrlKey && !e.metaKey);
};

/**
 * Get direction and granularity of a deletion input type, e.g. deleteWordBackward.
 *
 * @param {string} inputType
 * @returns {{backward: boolean, granularity: string}|null} Null if it is no directed deletion
 */
const getInputDeletion = (inputType) => {
    const match = /^delete(Content|Word|SoftLine|HardLine)(Backward|Forward)$/.exec(inputType);
    return match ? {backward: match[2] === 'Backward', granularity: INPUT_GRANULARITY[match[1]]} : null;
};

/**
 * Protect the drawing templates in an editor.
 *
 * @param {TinyMCE} editor
 * @param {Object} strings
 * @param {string} strings.guard Message when an action was blocked
 * @param {string} strings.guardsource Message when source code changes were not applied
 */
export const protect = (editor, strings) => {
    /** Number of templates in the last accepted state of the content (backstop). */
    let known = 0;
    /** Whether the backstop is restoring the content. */
    let restoring = false;
    /** The open notification, replaced by the next one. */
    let notification = null;

    const getTemplates = () => Template.findTemplates(editor);

    /**
     * Show a message in the editor.
     *
     * @param {string} message
     */
    const notify = (message) => {
        if (notification) {
            notification.close();
        }
        notification = editor.notificationManager.open({text: message, type: 'warning', timeout: 4000});
    };

    /**
     * Abort an event and tell the user why.
     *
     * @param {Event} e
     * @param {string} message
     */
    const block = (e, message = strings.guard) => {
        e.preventDefault();
        notify(message);
    };

    /**
     * Whether removing the content of a range removes a template.
     *
     * @param {Range|null} range
     * @returns {boolean}
     */
    const touchesTemplate = (range) => !!range && !range.collapsed
        && getTemplates().some((img) => range.intersectsNode(img));

    /**
     * Get the content a deletion removes: the selection, or with a collapsed caret the
     * neighbouring character, word or line, determined by the browser's own caret movement.
     *
     * @param {boolean} backward
     * @param {string} granularity 'character', 'word' or 'lineboundary'
     * @returns {Range|null}
     */
    const getDeletionRange = (backward, granularity) => {
        const range = editor.selection.getRng();
        if (!range.collapsed) {
            return range;
        }
        const selection = editor.getWin().getSelection();
        if (!selection || typeof selection.modify !== 'function') {
            return null;
        }
        const saved = range.cloneRange();
        try {
            selection.modify('extend', backward ? 'backward' : 'forward', granularity);
            return selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
        } finally {
            selection.removeAllRanges();
            selection.addRange(saved);
        }
    };

    /**
     * Get the ranges a native beforeinput event changes. Events fired by TinyMCE itself have none.
     *
     * @param {InputEvent} e
     * @returns {Range[]}
     */
    const getTargetRanges = (e) => {
        try {
            return e.getTargetRanges().map((staticRange) => {
                const range = editor.getDoc().createRange();
                range.setStart(staticRange.startContainer, staticRange.startOffset);
                range.setEnd(staticRange.endContainer, staticRange.endOffset);
                return range;
            });
        } catch (error) {
            return [];
        }
    };

    // Layer 1: prevent.

    // Delete and Backspace next to or on a template, typing over a selection with a template.
    editor.on('keydown', (e) => {
        if (e.isDefaultPrevented() || e.isComposing || !getTemplates().length) {
            return;
        }
        let range = null;
        if (e.key === 'Backspace' || e.key === 'Delete') {
            range = getDeletionRange(e.key === 'Backspace', getKeyGranularity(e));
        } else if (isTypingKey(e)) {
            range = editor.selection.getRng();
        }
        if (touchesTemplate(range)) {
            block(e);
        }
    });

    // All other input, e.g. virtual keyboards, input methods, drag and drop, browser menus.
    editor.on('beforeinput', (e) => {
        const inputType = e.inputType || '';
        if (e.isDefaultPrevented() || inputType.startsWith('history') || inputType.startsWith('format')
                || !getTemplates().length) {
            return;
        }
        const ranges = getTargetRanges(e);
        if (ranges.length) {
            if (ranges.some(touchesTemplate)) {
                block(e);
            }
            return;
        }
        const deletion = getInputDeletion(inputType);
        const range = deletion ? getDeletionRange(deletion.backward, deletion.granularity) : editor.selection.getRng();
        if (touchesTemplate(range)) {
            block(e);
        }
    });

    editor.on('cut', (e) => {
        if (touchesTemplate(editor.selection.getRng())) {
            block(e);
        }
    });

    editor.on('dragstart', (e) => {
        if (Template.isTemplate(e.target) || touchesTemplate(editor.selection.getRng())) {
            block(e);
        }
    });

    // Menus, toolbar buttons, dialogs (e.g. image properties) and other plugins.
    editor.on('BeforeExecCommand', (e) => {
        const command = (e.command || '').toLowerCase();
        let blocked = false;
        if (command === 'delete' || command === 'forwarddelete') {
            blocked = touchesTemplate(getDeletionRange(command === 'delete', 'character'));
        } else if (SELECTION_COMMANDS.includes(command)) {
            blocked = touchesTemplate(editor.selection.getRng());
        } else if (TABLE_DELETE_COMMANDS.test(command)) {
            blocked = containsTemplate(editor.dom.getParent(editor.selection.getStart(), 'table'));
        } else if (command === 'mceremovenode') {
            blocked = containsTemplate(e.value || editor.selection.getNode());
        }
        if (blocked) {
            block(e);
        }
    });

    // No resize handles on templates. The attribute is internal and never saved.
    editor.on('PreInit', () => {
        editor.parser.addAttributeFilter(Template.ATTR_TEMPLATE, (nodes) => {
            nodes.forEach((node) => {
                if (node.attr(Template.ATTR_TEMPLATE) === '1') {
                    node.attr('data-mce-resize', 'false');
                }
            });
        });
    });

    // A pasted copy of a template becomes a normal image, so only the original is protected.
    editor.on('PastePostProcess', (e) => {
        e.node.querySelectorAll(`img[${Template.ATTR_TEMPLATE}]`).forEach((img) => {
            [Template.ATTR_TEMPLATE, Template.ATTR_BACKGROUND, Template.ATTR_OVERLAY].forEach((name) => {
                img.removeAttribute(name);
            });
        });
    });

    // Layer 2: content set by the source code view or by other plugins.
    editor.on('BeforeSetContent', (e) => {
        // Raw content comes from the undo history or the saved start content.
        if (e.isDefaultPrevented() || e.format === 'raw') {
            return;
        }
        const templates = getTemplates();
        if (!templates.length) {
            return;
        }
        if (e.selection) {
            // Content inserted at the selection replaces it.
            if (touchesTemplate(editor.selection.getRng())) {
                block(e);
            }
        } else if (typeof e.content === 'string' && !keepsTemplates(templates, e.content)) {
            block(e, strings.guardsource);
        }
    });

    // Layer 3: backstop.

    /**
     * Accept the current content, e.g. after loading or restoring it from the undo history.
     */
    const accept = () => {
        known = getTemplates().length;
    };

    /**
     * Undo the last change if it removed a template.
     */
    const verify = () => {
        const count = getTemplates().length;
        if (restoring || count >= known) {
            known = Math.max(known, count);
            return;
        }
        restoring = true;
        try {
            const undoManager = editor.undoManager;
            // Record the current state, so that undo returns exactly to the state before the change.
            undoManager.add();
            const level = undoManager.undo();
            const index = level ? undoManager.data.indexOf(level) : -1;
            if (index !== -1) {
                // Drop the state without the template, so it cannot be restored with redo.
                undoManager.data.length = index + 1;
            }
        } finally {
            restoring = false;
        }
        accept();
        notify(strings.guard);
    };

    editor.on('init Undo Redo', accept);
    editor.on('SetContent', (e) => (e.format === 'raw' ? accept() : verify()));
    editor.on('input ExecCommand', verify);
};
