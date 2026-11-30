// These tests need MongoDB 4.2. Start it with: docker compose -f docker-compose-test.yml up -d --wait
module.exports = {
  preset: 'ts-jest',
  rootDir: 'src',
  testRegex: '\\.db-spec\\.ts$',
  testEnvironment: 'node',
  testTimeout: 20000,
};
