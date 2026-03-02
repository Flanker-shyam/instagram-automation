import * as fs from 'fs';
import * as path from 'path';

/**
 * Validates: Requirements 12.1
 *
 * Verifies that all API keys, tokens, and secrets are loaded from
 * environment variables (via ConfigService.get or process.env) and
 * not hardcoded anywhere in the source code.
 */
describe('No Hardcoded Secrets', () => {
  const srcDir = path.resolve(__dirname, '..');

  /** Collect all .ts source files (excluding spec/test files) */
  function getSourceFiles(dir: string): string[] {
    const files: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory() && entry.name !== 'node_modules') {
        files.push(...getSourceFiles(fullPath));
      } else if (
        entry.isFile() &&
        entry.name.endsWith('.ts') &&
        !entry.name.includes('.spec.') &&
        !entry.name.includes('.test.')
      ) {
        files.push(fullPath);
      }
    }
    return files;
  }

  const sourceFiles = getSourceFiles(srcDir);

  it('should have source files to scan', () => {
    expect(sourceFiles.length).toBeGreaterThan(0);
  });

  it('should not contain hardcoded API key patterns (sk-...)', () => {
    const pattern = /sk-[a-zA-Z0-9]{20,}/;
    for (const file of sourceFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      const match = content.match(pattern);
      expect(match).toBeNull();
    }
  });

  it('should not contain hardcoded long bearer tokens', () => {
    // Match Bearer followed by a long alphanumeric string (not a variable reference)
    const pattern = /Bearer [a-zA-Z0-9_-]{20,}/;
    for (const file of sourceFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      const lines = content.split('\n');
      for (const line of lines) {
        if (line.includes('Bearer') && !line.includes('${') && !line.includes('`')) {
          const match = line.match(pattern);
          if (match) {
            fail(`Hardcoded bearer token found in ${file}: ${line.trim()}`);
          }
        }
      }
    }
  });

  it('should not contain hardcoded secret/key string assignments', () => {
    // Matches: apiKey = 'some-long-value' or secret: 'some-long-value'
    const pattern = /(?:apiKey|secret|token|password)\s*[:=]\s*['"][a-zA-Z0-9_-]{20,}['"]/i;
    for (const file of sourceFiles) {
      const content = fs.readFileSync(file, 'utf-8');
      const lines = content.split('\n');
      for (const line of lines) {
        // Skip type annotations, interface definitions, and comments
        if (line.trim().startsWith('//') || line.trim().startsWith('*') || line.includes('interface') || line.includes('type ')) {
          continue;
        }
        const match = line.match(pattern);
        if (match) {
          fail(`Hardcoded secret found in ${file}: ${line.trim()}`);
        }
      }
    }
  });

  it('should load Instagram credentials from ConfigService', () => {
    const publisherPath = sourceFiles.find((f) => f.includes('instagram-publisher.service.ts'));
    expect(publisherPath).toBeDefined();

    const content = fs.readFileSync(publisherPath!, 'utf-8');
    expect(content).toContain("configService.get<string>('INSTAGRAM_ACCESS_TOKEN'");
    expect(content).toContain("configService.get<string>('INSTAGRAM_BUSINESS_ACCOUNT_ID'");
    expect(content).toContain("configService.get<string>('FACEBOOK_APP_ID')");
    expect(content).toContain("configService.get<string>('FACEBOOK_APP_SECRET')");
    expect(content).toContain("configService.get<string>('IMAGE_SIGNING_SECRET')");
  });

  it('should load Telegram bot token from ConfigService', () => {
    const telegramModulePath = sourceFiles.find((f) => f.includes('telegram.module.ts'));
    expect(telegramModulePath).toBeDefined();

    const content = fs.readFileSync(telegramModulePath!, 'utf-8');
    expect(content).toContain("configService.get<string>('TELEGRAM_BOT_TOKEN'");
  });

  it('should load AI provider config from ConfigService', () => {
    const providersModulePath = sourceFiles.find((f) => f.includes('providers.module.ts'));
    expect(providersModulePath).toBeDefined();

    const content = fs.readFileSync(providersModulePath!, 'utf-8');
    expect(content).toContain("configService.get<string>('AI_PROVIDERS'");
    expect(content).toContain("configService.get<string>('AI_DEFAULT_TEXT_PROVIDER'");
    expect(content).toContain("configService.get<string>('AI_DEFAULT_IMAGE_PROVIDER'");
  });

  it('should load Redis URL from ConfigService', () => {
    const orchestratorModulePath = sourceFiles.find((f) => f.includes('orchestrator.module.ts'));
    expect(orchestratorModulePath).toBeDefined();

    const content = fs.readFileSync(orchestratorModulePath!, 'utf-8');
    expect(content).toContain("configService.get<string>('REDIS_URL'");
  });

  it('should not have any hardcoded default signing secret', () => {
    const publisherPath = sourceFiles.find((f) => f.includes('instagram-publisher.service.ts'));
    expect(publisherPath).toBeDefined();

    const content = fs.readFileSync(publisherPath!, 'utf-8');
    expect(content).not.toContain('default-signing-secret');
  });

  it('.env.example should document all required environment variables', () => {
    const envExamplePath = path.resolve(__dirname, '../../.env.example');
    const content = fs.readFileSync(envExamplePath, 'utf-8');

    const requiredVars = [
      'TELEGRAM_BOT_TOKEN',
      'INSTAGRAM_ACCESS_TOKEN',
      'INSTAGRAM_BUSINESS_ACCOUNT_ID',
      'FACEBOOK_APP_ID',
      'FACEBOOK_APP_SECRET',
      'IMAGE_HOSTING_BASE_URL',
      'IMAGE_SIGNING_SECRET',
      'REDIS_URL',
      'AI_DEFAULT_TEXT_PROVIDER',
      'AI_DEFAULT_IMAGE_PROVIDER',
      'AI_PROVIDERS',
    ];

    for (const varName of requiredVars) {
      expect(content).toContain(varName);
    }
  });
});
