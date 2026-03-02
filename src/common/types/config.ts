export interface ProviderEntry {
  kind: 'text' | 'image' | 'template';
  apiKey: string;
  options: Record<string, unknown>;
  enabled: boolean;
}

export interface AIProviderConfig {
  defaultTextProvider: string;
  defaultImageProvider: string;
  defaultTemplateProvider?: string;
  providers: Record<string, ProviderEntry>;
}

export interface InstagramConfig {
  accessToken: string;
  instagramBusinessAccountId: string;
  pageId: string;
  imageHostingBaseUrl: string;
}
