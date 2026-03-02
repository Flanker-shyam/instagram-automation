import { Injectable } from '@nestjs/common';
import { ProviderRegistry } from './provider-registry';
import { AIProviderConfig } from '../common/types';
import { ITextProvider } from './interfaces/text-provider.interface';
import { IImageProvider } from './interfaces/image-provider.interface';
import { ITemplateProvider } from './interfaces/template-provider.interface';

@Injectable()
export class ProviderFactory {
  constructor(
    private readonly registry: ProviderRegistry,
    private readonly config: AIProviderConfig,
  ) {}

  getTextProvider(): ITextProvider {
    return this.registry.getText(this.config.defaultTextProvider);
  }

  getImageProvider(): IImageProvider {
    return this.registry.getImage(this.config.defaultImageProvider);
  }

  getTemplateProvider(): ITemplateProvider | null {
    if (!this.config.defaultTemplateProvider) return null;
    return this.registry.getTemplate(this.config.defaultTemplateProvider);
  }

  /** Validate that all default providers exist and are enabled at startup */
  validate(): void {
    const textEntry = this.config.providers[this.config.defaultTextProvider];
    if (!textEntry || !textEntry.enabled) {
      throw new Error(
        `Default text provider "${this.config.defaultTextProvider}" is not configured or is disabled.`,
      );
    }

    const imageEntry = this.config.providers[this.config.defaultImageProvider];
    if (!imageEntry || !imageEntry.enabled) {
      throw new Error(
        `Default image provider "${this.config.defaultImageProvider}" is not configured or is disabled.`,
      );
    }

    if (this.config.defaultTemplateProvider) {
      const tplEntry = this.config.providers[this.config.defaultTemplateProvider];
      if (!tplEntry || !tplEntry.enabled) {
        throw new Error(
          `Default template provider "${this.config.defaultTemplateProvider}" is not configured or is disabled.`,
        );
      }
    }

    // Verify providers are actually registered
    this.registry.getText(this.config.defaultTextProvider);
    this.registry.getImage(this.config.defaultImageProvider);
    if (this.config.defaultTemplateProvider) {
      this.registry.getTemplate(this.config.defaultTemplateProvider);
    }
  }
}
