export default {
  plugins: {
    tailwindcss: {},
    'postcss-color-functional-notation': { preserve: false },
    'postcss-preset-env': {
      stage: 2,
      browsers: 'safari >= 11, ios >= 11',
      features: {
        'color-functional-notation': true,
        'custom-properties': false,
        'opacity-percentage': true,
      },
    },
    autoprefixer: {},
  },
};


