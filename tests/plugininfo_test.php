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
 * Unit tests for the editor mode and permission decisions of tiny_sketch.
 *
 * @package     tiny_sketch
 * @copyright   2026 Dennis Pfahl, ssystems GmbH <dpfahl@ssystems.de>
 * @license     https://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

namespace tiny_sketch;

/**
 * Tests for {@see plugininfo}: when the plugin is enabled and which mode the editor gets.
 *
 * Covers the drawing template feature: only users who may edit questions get the
 * template marking function, students only get the drawing function in editors with files.
 *
 * @package     tiny_sketch
 * @copyright   2026 Dennis Pfahl, ssystems GmbH <dpfahl@ssystems.de>
 * @license     https://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 * @covers      \tiny_sketch\plugininfo
 */
final class plugininfo_test extends \advanced_testcase {
    /**
     * Create a course with a quiz, a teacher and a student.
     *
     * The course context is where questions are edited (essay response template editor),
     * the quiz module context is where students answer (quiz attempt editor).
     *
     * @return array{coursecontext: \context_course, quizcontext: \context_module, teacher: \stdClass, student: \stdClass}
     */
    private function create_fixture(): array {
        $generator = $this->getDataGenerator();
        $course = $generator->create_course();
        $quiz = $generator->create_module('quiz', ['course' => $course->id]);

        return [
            'coursecontext' => \context_course::instance($course->id),
            'quizcontext' => \context_module::instance($quiz->cmid),
            'teacher' => $generator->create_and_enrol($course, 'editingteacher'),
            'student' => $generator->create_and_enrol($course, 'student'),
        ];
    }

    /**
     * Data provider for {@see test_is_enabled_and_mode()}.
     *
     * @return array[] role, context key, maxfiles, expected enabled, canupload, canmarktemplate
     */
    public static function mode_provider(): array {
        return [
            // Essay response template editor while editing a question: no file area.
            'teacher, question editor without files' => ['teacher', 'coursecontext', 0, true, false, true],
            'teacher, editor with files' => ['teacher', 'coursecontext', -1, true, true, true],
            // Teachers previewing a quiz keep the marking function (intended).
            'teacher, quiz preview with files' => ['teacher', 'quizcontext', -1, true, true, true],
            // Students answering an essay question with the "HTML editor with file picker" format.
            'student, quiz attempt with files' => ['student', 'quizcontext', -1, true, true, false],
            // Students in an editor without files keep the unchanged upstream behaviour: disabled.
            'student, quiz attempt without files' => ['student', 'quizcontext', 0, false, false, false],
        ];
    }

    /**
     * The plugin is enabled for drawing (files allowed) or template marking (question editors),
     * and the configuration tells the editor which functions to offer.
     *
     * @dataProvider mode_provider
     * @param string $role Fixture key of the user to log in as
     * @param string $contextkey Fixture key of the editor context
     * @param int $maxfiles Value of the editor option maxfiles
     * @param bool $enabled Expected result of is_enabled()
     * @param bool $canupload Expected value of params.canupload
     * @param bool $canmarktemplate Expected value of params.canmarktemplate
     */
    public function test_is_enabled_and_mode(
        string $role,
        string $contextkey,
        int $maxfiles,
        bool $enabled,
        bool $canupload,
        bool $canmarktemplate
    ): void {
        $this->resetAfterTest();
        $fixture = $this->create_fixture();
        $this->setUser($fixture[$role]);
        $context = $fixture[$contextkey];
        $options = ['maxfiles' => $maxfiles];

        $this->assertSame($enabled, plugininfo::is_enabled($context, $options, []));
        $this->assertSame($canmarktemplate, plugininfo::can_mark_template($context));

        $params = plugininfo::get_plugin_configuration_for_context($context, $options, [])['data']['params'];
        $this->assertSame($canupload, $params['canupload']);
        $this->assertSame($canmarktemplate, $params['canmarktemplate']);
        // Existing upstream parameters are still delivered unchanged.
        $this->assertSame($context->id, $params['contextid']);
        $this->assertArrayHasKey('sesskey', $params);
        $this->assertArrayHasKey('forceaccessibility', $params);
    }

    /**
     * Guests and users who are not logged in never get the plugin, regardless of files.
     */
    public function test_disabled_for_guests_and_anonymous_users(): void {
        $this->resetAfterTest();
        $fixture = $this->create_fixture();

        $this->setUser(null);
        $this->assertFalse(plugininfo::is_enabled($fixture['coursecontext'], ['maxfiles' => -1], []));

        $this->setGuestUser();
        $this->assertFalse(plugininfo::is_enabled($fixture['coursecontext'], ['maxfiles' => -1], []));
        $this->assertFalse(plugininfo::is_enabled($fixture['coursecontext'], ['maxfiles' => 0], []));
    }
}
