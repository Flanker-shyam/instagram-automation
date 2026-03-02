import { OpenClawTemplateProvider } from './openclaw-template.provider';
import axios from 'axios';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('OpenClawTemplateProvider', () => {
  beforeEach(() => jest.clearAllMocks());

  it('should have correct id and kind', () => {
    const provider = new OpenClawTemplateProvider('openclaw', 'key', {});
    expect(provider.id).toBe('openclaw');
    expect(provider.kind).toBe('template');
  });

  it('should use custom baseUrl from options', () => {
    const provider = new OpenClawTemplateProvider('openclaw', 'key', {
      baseUrl: 'https://custom.api.com/v2',
    });
    // Verify via a call
    mockedAxios.get.mockResolvedValue({ data: { templates: [] } });
    provider.listTemplates();
    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://custom.api.com/v2/templates',
      expect.any(Object),
    );
  });

  describe('renderTemplate', () => {
    it('should call the render endpoint with correct parameters', async () => {
      const provider = new OpenClawTemplateProvider('openclaw', 'my-key', {});
      const imageData = Buffer.from('rendered-image');
      mockedAxios.post.mockResolvedValue({ data: imageData });

      await provider.renderTemplate('tpl-001', { title: 'Hello', subtitle: 'World' });

      expect(mockedAxios.post).toHaveBeenCalledWith(
        'https://api.openclaw.com/v1/templates/tpl-001/render',
        { variables: { title: 'Hello', subtitle: 'World' } },
        {
          headers: {
            Authorization: 'Bearer my-key',
            'Content-Type': 'application/json',
          },
          responseType: 'arraybuffer',
        },
      );
    });

    it('should return properly structured ImageResult', async () => {
      const provider = new OpenClawTemplateProvider('openclaw', 'key', {});
      const imageData = Buffer.from('rendered-image');
      mockedAxios.post.mockResolvedValue({ data: imageData });

      const result = await provider.renderTemplate('tpl-001', { title: 'Test' });

      expect(result).toEqual({
        buffer: Buffer.from(imageData),
        mimeType: 'image/png',
        width: 1080,
        height: 1080,
        altText: 'Template tpl-001',
      });
    });

    it('should include template id in altText', async () => {
      const provider = new OpenClawTemplateProvider('openclaw', 'key', {});
      mockedAxios.post.mockResolvedValue({ data: Buffer.from('img') });

      const result = await provider.renderTemplate('my-template-42', {});
      expect(result.altText).toBe('Template my-template-42');
    });

    it('should propagate HTTP errors', async () => {
      const provider = new OpenClawTemplateProvider('openclaw', 'key', {});
      mockedAxios.post.mockRejectedValue(new Error('404 Not Found'));

      await expect(
        provider.renderTemplate('bad-id', {}),
      ).rejects.toThrow('404 Not Found');
    });
  });

  describe('listTemplates', () => {
    it('should call the templates endpoint with auth header', async () => {
      const provider = new OpenClawTemplateProvider('openclaw', 'my-key', {});
      mockedAxios.get.mockResolvedValue({ data: { templates: [] } });

      await provider.listTemplates();

      expect(mockedAxios.get).toHaveBeenCalledWith(
        'https://api.openclaw.com/v1/templates',
        { headers: { Authorization: 'Bearer my-key' } },
      );
    });

    it('should map API response to TemplateInfo array', async () => {
      const provider = new OpenClawTemplateProvider('openclaw', 'key', {});
      mockedAxios.get.mockResolvedValue({
        data: {
          templates: [
            { id: 'tpl-1', name: 'Bold Post', preview_url: 'https://img/1.png' },
            { id: 'tpl-2', name: 'Minimal', preview_url: 'https://img/2.png' },
          ],
        },
      });

      const result = await provider.listTemplates();

      expect(result).toEqual([
        { id: 'tpl-1', name: 'Bold Post', previewUrl: 'https://img/1.png' },
        { id: 'tpl-2', name: 'Minimal', previewUrl: 'https://img/2.png' },
      ]);
    });

    it('should return empty array when no templates', async () => {
      const provider = new OpenClawTemplateProvider('openclaw', 'key', {});
      mockedAxios.get.mockResolvedValue({ data: { templates: [] } });

      const result = await provider.listTemplates();
      expect(result).toEqual([]);
    });

    it('should handle missing templates field gracefully', async () => {
      const provider = new OpenClawTemplateProvider('openclaw', 'key', {});
      mockedAxios.get.mockResolvedValue({ data: {} });

      const result = await provider.listTemplates();
      expect(result).toEqual([]);
    });

    it('should propagate HTTP errors', async () => {
      const provider = new OpenClawTemplateProvider('openclaw', 'key', {});
      mockedAxios.get.mockRejectedValue(new Error('Network Error'));

      await expect(provider.listTemplates()).rejects.toThrow('Network Error');
    });
  });
});
