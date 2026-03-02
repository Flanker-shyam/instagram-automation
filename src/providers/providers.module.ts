import { Module, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ProviderRegistry } from './provider-registry';
import { ProviderFactory } from './provider-factory';
import { AIProviderConfig } from '../common/types';
import { OpenAITextProvider } from './text/openai-text.provider';
import { GroqTextProvider } from './text/groq-text.provider';
import { DalleImageProvider } from './image/dalle-image.provider';
import { StabilityImageProvider } from './image/stability-image.provider';
import { PollinationsImageProvider } from './image/pollinations-image.provider';
import { OpenClawTemplateProvider } from './template/openclaw-template.provider';

@Module({
  providers: [
    ProviderRegistry,
    {
      provide: 'AI_PROVIDER_CONFIG',
      useFactory: (configService: ConfigService): AIProviderConfig => ({
        defaultTextProvider: configService.get<string>('AI_DEFAULT_TEXT_PROVIDER', 'openai-gpt4o'),
        defaultImageProvider: configService.get<string>('AI_DEFAULT_IMAGE_PROVIDER', 'dalle3'),
        defaultTemplateProvider: configService.get<string>('AI_DEFAULT_TEMPLATE_PROVIDER', ''),
        providers: JSON.parse(configService.get<string>('AI_PROVIDERS', '{}')),
      }),
      inject: [ConfigService],
    },
    {
      provide: ProviderFactory,
      useFactory: (registry: ProviderRegistry, config: AIProviderConfig) => {
        return new ProviderFactory(registry, config);
      },
      inject: [ProviderRegistry, 'AI_PROVIDER_CONFIG'],
    },
  ],
  exports: [ProviderFactory, ProviderRegistry],
})
export class ProvidersModule implements OnModuleInit {
  constructor(
    private readonly registry: ProviderRegistry,
    private readonly factory: ProviderFactory,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit() {
    const config: AIProviderConfig = {
      defaultTextProvider: this.configService.get<string>('AI_DEFAULT_TEXT_PROVIDER', 'openai-gpt4o'),
      defaultImageProvider: this.configService.get<string>('AI_DEFAULT_IMAGE_PROVIDER', 'dalle3'),
      defaultTemplateProvider: this.configService.get<string>('AI_DEFAULT_TEMPLATE_PROVIDER', ''),
      providers: JSON.parse(this.configService.get<string>('AI_PROVIDERS', '{}')),
    };

    // Register enabled providers
    for (const [id, entry] of Object.entries(config.providers)) {
      if (!entry.enabled) continue;

      switch (entry.kind) {
        case 'text':
          if (id.startsWith('openai')) {
            this.registry.registerText(
              new OpenAITextProvider(id, entry.apiKey, entry.options),
            );
          } else if (id.startsWith('groq')) {
            this.registry.registerText(
              new GroqTextProvider(id, entry.apiKey, entry.options),
            );
          }
          break;
        case 'image':
          if (id.startsWith('dalle')) {
            this.registry.registerImage(
              new DalleImageProvider(id, entry.apiKey, entry.options),
            );
          } else if (id.startsWith('stability')) {
            this.registry.registerImage(
              new StabilityImageProvider(id, entry.apiKey, entry.options),
            );
          } else if (id.startsWith('pollinations')) {
            this.registry.registerImage(
              new PollinationsImageProvider(id, entry.apiKey, entry.options),
            );
          }
          break;
        case 'template':
          if (id.startsWith('openclaw')) {
            this.registry.registerTemplate(
              new OpenClawTemplateProvider(id, entry.apiKey, entry.options),
            );
          }
          break;
      }
    }

    // Validate defaults exist
    this.factory.validate();
  }
}
