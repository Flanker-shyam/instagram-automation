import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PostStatusEnum } from '../constants';

@Entity('post_records')
export class PostRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  chatId: string;

  @Column({ length: 500 })
  topic: string;

  @Column({ type: 'varchar', length: 10 })
  postType: 'single' | 'carousel';

  @Column({
    type: 'varchar',
    length: 20,
    default: PostStatusEnum.QUEUED,
  })
  status: string;

  @Column({ type: 'text', default: '' })
  caption: string;

  @Column({ type: 'simple-json', default: '[]' })
  hashtags: string[];

  @Column({ type: 'simple-json', default: '[]' })
  imageUrls: string[];

  @Column({ type: 'varchar', nullable: true })
  instagramPostId: string | null;

  @Column({ type: 'varchar', nullable: true })
  permalink: string | null;

  @Column({ type: 'datetime', nullable: true })
  scheduledAt: Date | null;

  @Column({ type: 'datetime', nullable: true })
  publishedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column({ type: 'text', nullable: true })
  error: string | null;

  @Column({ type: 'simple-json', nullable: true })
  metadata: {
    style?: { tone: string; colorScheme?: string; fontStyle?: string };
    slideCount?: number;
    estimatedReach?: 'low' | 'medium' | 'high';
    generationTimeMs?: number;
    aiProvider?: string;
    imageProvider?: string;
  } | null;
}
