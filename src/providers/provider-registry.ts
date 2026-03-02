import { Injectable } from '@nestjs/common';
import { ITextProvider } from './interfaces/text-provider.interface';
import { IImageProvider } from './interfaces/image-provider.interface';
import { ITemplateProvider } from './interfaces/template-provider.interface';

@Injectable()
export class ProviderRegistry {
  private textProviders = new Map<string, ITextProvider>();
  private imageProviders = new Map<string, IImageProvider>();
  private templateProviders = new Map<string, ITemplateProvider>();

  registerText(provider: ITextProvider): void {
    this.textProviders.set(provider.id, provider);
  }

  registerImage(provider: IImageProvider): void {
    this.imageProviders.set(provider.id, provider);
  }

  registerTemplate(provider: ITemplateProvider): void {
    this.templateProviders.set(provider.id, provider);
  }

  getText(id: string): ITextProvider {
    const provider = this.textProviders.get(id);
    if (!provider) {
      throw new Error(`Text provider "${id}" not found in registry. Available: [${[...this.textProviders.keys()].join(', ')}]`);
    }
    return provider;
  }

  getImage(id: string): IImageProvider {
    const provider = this.imageProviders.get(id);
    if (!provider) {
      throw new Error(`Image provider "${id}" not found in registry. Available: [${[...this.imageProviders.keys()].join(', ')}]`);
    }
    return provider;
  }

  getTemplate(id: string): ITemplateProvider {
    const provider = this.templateProviders.get(id);
    if (!provider) {
      throw new Error(`Template provider "${id}" not found in registry. Available: [${[...this.templateProviders.keys()].join(', ')}]`);
    }
    return provider;
  }

  listText(): ITextProvider[] {
    return [...this.textProviders.values()];
  }

  listImage(): IImageProvider[] {
    return [...this.imageProviders.values()];
  }

  listTemplate(): ITemplateProvider[] {
    return [...this.templateProviders.values()];
  }
}
