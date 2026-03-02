import { ImageResult } from '../../common/types';

export type TemplateInfo = { id: string; name: string; previewUrl: string };

export interface ITemplateProvider {
  readonly id: string;
  readonly kind: 'template';

  renderTemplate(
    templateId: string,
    variables: Record<string, string>,
  ): Promise<ImageResult>;
  listTemplates(): Promise<TemplateInfo[]>;
}

export const TEMPLATE_PROVIDER = Symbol('TEMPLATE_PROVIDER');
