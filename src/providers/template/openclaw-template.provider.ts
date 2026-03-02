import axios from 'axios';
import { ITemplateProvider, TemplateInfo } from '../interfaces/template-provider.interface';
import { ImageResult } from '../../common/types';

export class OpenClawTemplateProvider implements ITemplateProvider {
  readonly kind = 'template' as const;
  private apiKey: string;
  private baseUrl: string;

  constructor(
    readonly id: string,
    apiKey: string,
    private options: Record<string, unknown>,
  ) {
    this.apiKey = apiKey;
    this.baseUrl = (options.baseUrl as string) || 'https://api.openclaw.com/v1';
  }

  async renderTemplate(
    templateId: string,
    variables: Record<string, string>,
  ): Promise<ImageResult> {
    const response = await axios.post(
      `${this.baseUrl}/templates/${templateId}/render`,
      { variables },
      {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        responseType: 'arraybuffer',
      },
    );

    return {
      buffer: Buffer.from(response.data),
      mimeType: 'image/png',
      width: 1080,
      height: 1080,
      altText: `Template ${templateId}`,
    };
  }

  async listTemplates(): Promise<TemplateInfo[]> {
    const response = await axios.get(`${this.baseUrl}/templates`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
    });

    return (response.data.templates || []).map((t: any) => ({
      id: t.id,
      name: t.name,
      previewUrl: t.preview_url,
    }));
  }
}
