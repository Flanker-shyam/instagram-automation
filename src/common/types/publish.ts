export interface PublishResult {
  success: boolean;
  postId?: string;
  permalink?: string;
  error?: string;
}

export type MediaStatus = 'IN_PROGRESS' | 'FINISHED' | 'ERROR';
