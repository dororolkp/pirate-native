module.exports = {
  test: {
    include: ["tests/unit/**/*.test.ts"],
    setupFiles: ["tests/unit/setup.ts"],
    restoreMocks: true,
    maxWorkers: process.env.CI ? 2 : 4,
  },
};
