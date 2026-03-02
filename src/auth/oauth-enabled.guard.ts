import { Injectable, CanActivate, ExecutionContext, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class OAuthEnabledGuard implements CanActivate {
  private readonly logger = new Logger(OAuthEnabledGuard.name);
  private readonly isEnabled: boolean;

  constructor(private readonly configService: ConfigService) {
    const appId = this.configService.get<string>('FACEBOOK_APP_ID', '');
    const appSecret = this.configService.get<string>('FACEBOOK_APP_SECRET', '');
    this.isEnabled = !!(appId && appSecret);

    if (!this.isEnabled) {
      this.logger.error(
        'FACEBOOK_APP_ID or FACEBOOK_APP_SECRET is not configured. OAuth endpoints are disabled.',
      );
    }
  }

  canActivate(context: ExecutionContext): boolean {
    if (!this.isEnabled) {
      const response = context.switchToHttp().getResponse();
      response.status(503).json({
        statusCode: 503,
        message: 'OAuth is not configured. FACEBOOK_APP_ID and FACEBOOK_APP_SECRET must be set.',
      });
      return false;
    }
    return true;
  }
}
