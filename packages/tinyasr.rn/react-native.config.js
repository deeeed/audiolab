module.exports = {
  dependency: {
    platforms: {
      android: {
        sourceDir: './android',
        packageImportPath: 'import net.siteed.tinyasr.TinyAsrPackage;',
        packageInstance: 'new TinyAsrPackage()',
      },
      ios: {},
    },
  },
};
