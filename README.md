# tiny_sketch

## Description
Adds a simple "Paint" like program to the atto editor.  Features include simple shape tools, drawing, typing, colors, undo/redo.
Utilizes the open source "miniPaint" image editor.  https://github.com/viliusle/miniPaint

## Installation
Create the lib/editor/tinymce/plugins/sketch folder and place all files there.
Run through standard Moodle update/install process.

## Use
Set cursor in the editor and click the sketch icon.  The editor will open full screen.  Use a stylus, finger or mouse to create/edit image.
Click "Insert Sketch" to add to editor.

## Drawing templates (e.g. essay questions)
An image can be marked as a protected **drawing template**. Students draw on top of it without being able to
change, move or delete the template, and their drawing stays editable after saving.

**Teachers**
1. Create an essay question with the response format "HTML editor with file picker".
2. Add the image to the **Response template** (e.g. paste it). Images from external servers may not work as a template.
3. Right-click the image and choose **"Use as drawing template"**. Marked images have a dashed border in the editor.
   To undo this, right-click and choose "Remove drawing template".

Only users who can add or edit questions in the context (`moodle/question:add`, `moodle/question:editmine`,
`moodle/question:editall`) get the marking menu entries.

**Students**
- Select the image (or set the cursor into the answer) and click the sketch icon. The template is loaded as a protected
  bottom layer, and drawing happens on a new layer above it.
- "Insert Sketch" replaces the image with the combined picture (template plus drawing).
- Opening the sketch again restores the drawing as an editable layer. "Discard drawing" in the sketch window, or
  right-click "Reset to template" in the editor, removes the drawing.

**How it works**
- In the editor the image keeps the template and the drawing as PNG data URIs in `data-sketch-*` attributes, while `src`
  shows the combined picture. Review, grading and exports only use `src`, so they work unchanged (HTMLPurifier strips
  the data attributes on display).
- Inside miniPaint the template layer is protected by `miniPaint/template-guard.js`, which wraps miniPaint's action
  pipeline (miniPaint has no locked layers). Tools that would affect the template (e.g. crop, resize, flatten) are hidden.
- In the editor, users without the marking capability (students) cannot delete, move, resize, cut, replace or overwrite
  a template, including via the source code view (`amd/src/protection.js`). This protection runs in the browser: it
  prevents accidental and common changes, not deliberate manipulation with browser developer tools.

**Notes**
- With the response format "HTML editor" (without file picker) the sketch button is not available for students.
- The template protection depends on internal action names of the bundled miniPaint (4.14.1). After updating miniPaint,
  see `miniPaint/miniPaint update instructions.txt`.
