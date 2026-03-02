# Requirements Document

## Introduction

This feature adds Instagram OAuth integration to the Telegram bot, allowing non-developer users to connect their Instagram Business accounts directly from the bot. Currently, Instagram credentials are configured via `.env` file (developer-only). This feature introduces a Facebook OAuth flow triggered from Telegram, per-user token storage in the database, and adapts the existing Instagram publisher to operate in a multi-user context.

## Glossary

- **OAuth_Controller**: The NestJS HTTP controller that handles the Facebook OAuth callback endpoint and initiates the token exchange flow.
- **Telegram_Bot**: The existing Telegram bot service (`TelegramBotService`) that handles user commands and sends replies.
- **Instagram_Publisher**: The existing service (`InstagramPublisherService`) that publishes content to Instagram via the Graph API.
- **User_Account_Entity**: A new TypeORM entity that stores per-user Instagram credentials (access token, business account ID, page ID) linked to a Telegram user ID.
- **Token_Refresh_Service**: The service responsible for periodically checking and refreshing per-user long-lived tokens before they expire.
- **Facebook_OAuth_Dialog**: The Facebook login dialog URL where users grant Instagram permissions.
- **Auth_Code**: The short-lived authorization code returned by Facebook after the user grants permissions.
- **Short_Lived_Token**: The access token obtained by exchanging the Auth_Code, valid for approximately 1 hour.
- **Long_Lived_Token**: The access token obtained by exchanging a Short_Lived_Token, valid for approximately 60 days.
- **State_Parameter**: A cryptographically random string used to prevent CSRF attacks during the OAuth flow, linking the callback to a specific Telegram user.

## Requirements

### Requirement 1: Connect Command

**User Story:** As a Telegram user, I want to send a `/connect` command to the bot, so that I can start the process of linking my Instagram Business account.

#### Acceptance Criteria

1. WHEN a user sends the `/connect` command, THE Telegram_Bot SHALL reply with an inline keyboard containing a "Connect Instagram" button that opens the Facebook_OAuth_Dialog URL.
2. THE Telegram_Bot SHALL generate a unique State_Parameter for each `/connect` request and include the State_Parameter in the Facebook_OAuth_Dialog URL.
3. THE Telegram_Bot SHALL store the mapping between the State_Parameter and the Telegram user ID with a time-to-live of 10 minutes.
4. WHEN a user who already has a connected Instagram account sends `/connect`, THE Telegram_Bot SHALL inform the user that an account is already connected and offer to reconnect.

### Requirement 2: OAuth Callback Endpoint

**User Story:** As the system, I need an HTTP callback endpoint so that Facebook can redirect users back to the application after they grant permissions.

#### Acceptance Criteria

1. THE OAuth_Controller SHALL expose an HTTP GET endpoint at `/auth/instagram/callback` that accepts `code` and `state` query parameters.
2. WHEN the OAuth_Controller receives a callback with a valid State_Parameter, THE OAuth_Controller SHALL exchange the Auth_Code for a Short_Lived_Token using the Facebook Graph API.
3. WHEN the OAuth_Controller receives a callback with a valid State_Parameter, THE OAuth_Controller SHALL exchange the Short_Lived_Token for a Long_Lived_Token using the Facebook Graph API.
4. IF the State_Parameter in the callback does not match any stored mapping, THEN THE OAuth_Controller SHALL return an HTTP 400 response with an error message indicating an invalid or expired state.
5. IF the Auth_Code exchange fails, THEN THE OAuth_Controller SHALL return an HTTP 400 response with a descriptive error message.
6. WHEN the token exchange completes successfully, THE OAuth_Controller SHALL return an HTML page confirming that the Instagram account has been connected and instructing the user to return to Telegram.

### Requirement 3: Instagram Account Discovery

**User Story:** As the system, I need to fetch the user's Facebook Page ID and Instagram Business Account ID after obtaining tokens, so that the app can publish on behalf of the user.

#### Acceptance Criteria

1. WHEN a Long_Lived_Token is obtained, THE OAuth_Controller SHALL query the Facebook Graph API `/me/accounts` endpoint to retrieve the list of Facebook Pages the user manages.
2. WHEN the list of Facebook Pages is retrieved, THE OAuth_Controller SHALL query each Page's `instagram_business_account` field to find the linked Instagram Business Account ID.
3. IF the user has no Facebook Pages with a linked Instagram Business Account, THEN THE OAuth_Controller SHALL return an error page informing the user that no Instagram Business Account was found and provide guidance on how to set one up.
4. WHERE the user manages multiple Facebook Pages with linked Instagram Business Accounts, THE OAuth_Controller SHALL use the first discovered Instagram Business Account.

### Requirement 4: Per-User Credential Storage

**User Story:** As the system, I need to store per-user Instagram credentials in the database, so that each Telegram user's tokens are persisted and retrievable.

#### Acceptance Criteria

1. THE User_Account_Entity SHALL store the following fields: Telegram user ID, Long_Lived_Token (encrypted), Instagram Business Account ID, Facebook Page ID, token issued timestamp, and creation/update timestamps.
2. WHEN a new OAuth flow completes successfully, THE OAuth_Controller SHALL create or update the User_Account_Entity record for the corresponding Telegram user ID.
3. THE User_Account_Entity SHALL encrypt the Long_Lived_Token at rest using AES-256 encryption with a key derived from an environment variable.
4. WHEN the OAuth_Controller stores credentials, THE Telegram_Bot SHALL send a confirmation message to the user's Telegram chat stating "Instagram connected successfully."

### Requirement 5: Multi-User Instagram Publishing

**User Story:** As a Telegram user with a connected Instagram account, I want my posts to be published using my own Instagram credentials, so that content appears on my account.

#### Acceptance Criteria

1. WHEN the Instagram_Publisher processes a publish request, THE Instagram_Publisher SHALL look up the User_Account_Entity for the requesting user's Telegram chat ID to retrieve the user's Long_Lived_Token and Instagram Business Account ID.
2. IF no User_Account_Entity exists for the requesting user, THEN THE Instagram_Publisher SHALL return an error indicating that the user must first connect their Instagram account using `/connect`.
3. THE Instagram_Publisher SHALL use the per-user Long_Lived_Token and Instagram Business Account ID for all Graph API calls instead of environment variable values.

### Requirement 6: Per-User Token Auto-Refresh

**User Story:** As the system, I need to automatically refresh per-user Long_Lived_Tokens before they expire, so that users do not lose their Instagram connection.

#### Acceptance Criteria

1. THE Token_Refresh_Service SHALL check all stored User_Account_Entity records daily and identify tokens that will expire within 7 days.
2. WHEN a token is identified as expiring within 7 days, THE Token_Refresh_Service SHALL exchange the current Long_Lived_Token for a new Long_Lived_Token using the Facebook Graph API token refresh endpoint.
3. WHEN a token is refreshed successfully, THE Token_Refresh_Service SHALL update the User_Account_Entity with the new encrypted Long_Lived_Token and a new token issued timestamp.
4. IF a token refresh fails, THEN THE Token_Refresh_Service SHALL log the error and retry the refresh on the next daily check.
5. IF a token refresh fails for 3 consecutive days, THEN THE Token_Refresh_Service SHALL notify the affected user via Telegram that their Instagram connection needs to be re-established using `/connect`.

### Requirement 7: Disconnect Command

**User Story:** As a Telegram user, I want to disconnect my Instagram account from the bot, so that I can revoke access or switch accounts.

#### Acceptance Criteria

1. WHEN a user sends the `/disconnect` command, THE Telegram_Bot SHALL remove the User_Account_Entity record for that Telegram user ID from the database.
2. WHEN the User_Account_Entity record is removed, THE Telegram_Bot SHALL confirm to the user that their Instagram account has been disconnected.
3. IF a user sends `/disconnect` without a connected account, THEN THE Telegram_Bot SHALL inform the user that no Instagram account is currently connected.

### Requirement 8: OAuth Security

**User Story:** As the system, I need to ensure the OAuth flow is secure against common attacks, so that user credentials are protected.

#### Acceptance Criteria

1. THE OAuth_Controller SHALL validate the State_Parameter on every callback to prevent cross-site request forgery attacks.
2. THE OAuth_Controller SHALL expire State_Parameter mappings after 10 minutes to limit the window for replay attacks.
3. THE OAuth_Controller SHALL use HTTPS for all communication with the Facebook Graph API.
4. THE OAuth_Controller SHALL request only the minimum required Facebook permissions: `instagram_basic`, `instagram_content_publish`, and `pages_show_list`.
5. IF the `FACEBOOK_APP_ID` or `FACEBOOK_APP_SECRET` environment variables are not configured, THEN THE OAuth_Controller SHALL log an error at startup and disable the OAuth endpoints.

### Requirement 9: Connection Status Command

**User Story:** As a Telegram user, I want to check whether my Instagram account is connected, so that I know if I need to reconnect.

#### Acceptance Criteria

1. WHEN a user sends the `/status_ig` command, THE Telegram_Bot SHALL look up the User_Account_Entity for that Telegram user ID.
2. WHEN a User_Account_Entity exists, THE Telegram_Bot SHALL reply with the connected Instagram Business Account ID and the token expiry status (days remaining).
3. WHEN no User_Account_Entity exists, THE Telegram_Bot SHALL reply that no Instagram account is connected and suggest using `/connect`.
