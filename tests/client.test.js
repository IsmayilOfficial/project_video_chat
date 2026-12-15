const test = require('node:test');
const assert = require('node:assert/strict');

test('videoEffects exports complete background blur and camera filter presets', async () => {
  const {
    BACKGROUND_BLUR_OPTIONS,
    VIDEO_FILTER_OPTIONS,
    getBlurOption,
    getFilterOption,
  } = await import('../client/src/utils/videoEffects.js');

  assert.deepEqual(
    BACKGROUND_BLUR_OPTIONS.map((opt) => opt.id),
    ['off', 'soft', 'strong'],
  );
  assert.equal(getBlurOption('off').blurPx, 0);
  assert.equal(getBlurOption('soft').blurPx > 0, true);
  assert.equal(getBlurOption('strong').blurPx > getBlurOption('soft').blurPx, true);
  assert.equal(getBlurOption('unknown').id, 'off');

  assert.deepEqual(
    VIDEO_FILTER_OPTIONS.map((opt) => opt.id),
    ['none', 'studio', 'crisp', 'mono', 'cinematic'],
  );
  assert.equal(getFilterOption('none').cssFilter, 'none');
  assert.equal(getFilterOption('mono').cssFilter.includes('grayscale'), true);
  assert.equal(getFilterOption('nonexistent').id, 'none');
});
