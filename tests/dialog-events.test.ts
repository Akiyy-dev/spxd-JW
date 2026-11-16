import assert from 'node:assert/strict';
import test from 'node:test';
import {handleDialogCancel} from '../src/dialog-events.ts';

function cancelEvent(target: EventTarget, currentTarget: EventTarget) {
  const event = new Event('cancel', {bubbles: true, cancelable: true});
  Object.defineProperties(event, {target: {value: target}, currentTarget: {value: currentTarget}});
  return event;
}

test('cancelling a descendant file picker keeps the editor open', () => {
  const dialog = new EventTarget();
  const fileInput = new EventTarget();
  const event = cancelEvent(fileInput, dialog);
  let open = true;

  handleDialogCancel(event, () => { open = false; });

  assert.equal(open, true);
  assert.equal(event.defaultPrevented, false);
  assert.equal(event.cancelBubble, false);
});

test('the dialog own cancel event closes it once and prevents native closing', () => {
  const dialog = new EventTarget();
  const event = cancelEvent(dialog, dialog);
  let closes = 0;

  handleDialogCancel(event, () => { closes += 1; });

  assert.equal(closes, 1);
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.cancelBubble, true);
});

test('cancelling a nested preview never closes its parent editor', () => {
  const editor = new EventTarget();
  const preview = new EventTarget();
  let editorOpen = true;
  let previewOpen = true;

  handleDialogCancel(cancelEvent(preview, preview), () => { previewOpen = false; });
  handleDialogCancel(cancelEvent(preview, editor), () => { editorOpen = false; });

  assert.equal(previewOpen, false);
  assert.equal(editorOpen, true);
});
