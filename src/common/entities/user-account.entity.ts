import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('user_accounts')
export class UserAccount {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  telegramId: string;

  @Column({ type: 'text' })
  encryptedAccessToken: string;

  @Column()
  instagramBusinessAccountId: string;

  @Column()
  facebookPageId: string;

  @Column({ type: 'datetime' })
  tokenIssuedAt: Date;

  @Column({ type: 'int', default: 0 })
  consecutiveRefreshFailures: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
