export interface ContentStyle {
  tone: 'professional' | 'casual' | 'bold' | 'minimalist' | 'educational';
  colorScheme?: string;
  fontStyle?: string;
}

export interface ImageResult {
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  altText: string;
}

export interface CaptionResult {
  caption: string;
  callToAction: string;
  hooks: string[];
}

export interface ContentPlan {
  postType: 'single' | 'carousel';
  caption: string;
  callToAction: string;
  images: ImageResult[];
  suggestedHashtags: string[];
}

export interface CarouselSlide {
  index: number;
  headline: string;
  bodyText: string;
  image: ImageResult;
}

export interface CarouselPlan {
  slides: CarouselSlide[];
  caption: string;
  callToAction: string;
}

export interface HashtagSet {
  primary: string[];
  secondary: string[];
  trending: string[];
}

export interface OptimizedContent {
  caption: string;
  hashtags: string[];
  bestPostTime: Date;
  estimatedReach: 'low' | 'medium' | 'high';
  images: ImageResult[];
}
