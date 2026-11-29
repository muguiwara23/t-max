// Las teclas del control pasan primero por el módulo de T-Max TV (antes que React Native),
// igual que en las apps nativas de TV. Así OK, flechas, Menú, CH± y números llegan siempre.
const { withMainActivity } = require(require.resolve('expo/config-plugins', { paths: [process.cwd(), __dirname] }));

const METHOD = `
  // T-Max: teclas del control → módulo de T-Max TV.
  override fun dispatchKeyEvent(event: android.view.KeyEvent): Boolean {
    if (expo.modules.tmaxtv.TmaxKeys.onKey(event)) return true
    return super.dispatchKeyEvent(event)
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
