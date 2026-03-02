import OpenAI from 'openai';
import { ITextProvider } from '../interfaces/text-provider.interface';
import { CaptionResult, ContentStyle } from '../../common/types';

export class OpenAITextProvider implements ITextProvider {
  readonly kind = 'text' as const;
  private client: OpenAI;
  private model: string;

  constructor(
    readonly id: string,
    apiKey: string,
    options: Record<string, unknown>,
  ) {
    this.client = new OpenAI({ apiKey });
    this.model = (options.model as string) || 'gpt-4o';
  }

  async generateCaption(topic: string, style: ContentStyle): Promise<CaptionResult> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      messages: [
        {
          role: 'system',
          content: `You are an Instagram content strategist. Generate engaging captions optimized for reach and follower growth. Tone: ${style.tone}. Always include a hook (attention-grabbing first line) and a call-to-action.`,
        },
        {
          role: 'user',
          content: `Create an Instagram caption for the topic: "${topic}". Return JSON with fields: caption (string, max 2000 chars), callToAction (string), hooks (array of 3 alternative first lines).`,
        },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 1000,
    });

    const content = response.choices[0]?.message?.content || '{}';
    const parsed = JSON.parse(content);

    return {
      caption: (parsed.caption || '').slice(0, 2000),
      callToAction: parsed.callToAction || 'Follow for more!',
      hooks: parsed.hooks || [],
    };
  }

  async generateHashtags(topic: string, count: number): Promise<string[]> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      messages: [
        {
          role: 'system',
          content: 'You are a hashtag research expert for Instagram. Return relevant hashtags that balance reach and specificity.',
        },
        {
          role: 'user',
          content: `Generate ${count} Instagram hashtags for the topic: "${topic}". Return JSON with field: hashtags (array of strings, each starting with #).`,
        },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 500,
    });

    const content = response.choices[0]?.message?.content || '{}';
    const parsed = JSON.parse(content);
    return (parsed.hashtags || []).slice(0, count);
  }

  async analyzeTopicComplexity(topic: string): Promise<'simple' | 'moderate' | 'complex'> {
    const response = await this.client.chat.completions.create({
      model: this.model,
      messages: [
        {
          role: 'system',
          content: 'Analyze topic complexity for Instagram content. Simple = single idea, one image. Moderate = a few points, could be single or carousel. Complex = multiple points, best as carousel.',
        },
        {
          role: 'user',
          content: `Analyze complexity of: "${topic}". Return JSON with field: complexity ("simple", "moderate", or "complex").`,
        },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 100,
    });

    const content = response.choices[0]?.message?.content || '{}';
    const parsed = JSON.parse(content);
    return parsed.complexity || 'simple';
  }
}
