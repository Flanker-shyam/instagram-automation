export interface PostCommand {
  chatId: string;
  topic: string;
  postType: 'single' | 'carousel' | 'auto';
  slideCount?: number;
  scheduleAt?: Date;
  style?: string;
}

export interface PostResult {
  jobId: string;
  status: 'queued' | 'processing' | 'published' | 'scheduled' | 'failed';
  permalink?: string;
  error?: string;
}

export type PostStatus = {
  jobId: string;
  stage:
    | 'queued'
    | 'generating_text'
    | 'generating_images'
    | 'optimizing'
    | 'publishing'
    | 'done'
    | 'failed';
  progress: number;
  result?: PostResult;
};
