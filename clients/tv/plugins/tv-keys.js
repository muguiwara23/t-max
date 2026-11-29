// Pasa las teclas numéricas del control al módulo de T-Max TV (React Native TV no las envía).
const { withMainActivity } = require(require.resolve('expo/config-plugins', { paths: [process.cwd(), __dirname] }));

const METHOD = `
  // T-Max: números del control → ir a un canal por número.
  override fun onKeyDown(keyCode: Int, event: android.view.KeyEvent?): Boolean {
    if (keyCode >= android.view.KeyEvent.KEYCODE_0 && keyCode <= android.view.KeyEvent.KEYCODE_9) {
      if (expo.modules.tmaxtv.TmaxKeys.digit(keyCode - android.view.KeyEvent.KEYCODE_0)) return true
    }
    return super.onKeyDown(keyCode, event)
  }
`;

module.exports = function withTvKeys(config) {
  return withMainActivity(config, (c) => {
    let src = c.modResults.contents;
    if (!src.includes('TmaxKeys')) {
      const end = src.lastIndexOf('}');
      src = src.slice(0, end) + METHOD + src.slice(end);
    }
    c.modResults.contents = src;
    return c;
  });
};
