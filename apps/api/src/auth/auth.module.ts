import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { User, UserSchema } from '../database/schemas/user.schema';
import { AuthSession, AuthSessionSchema } from '../database/schemas/auth-session.schema';
import { OtpChallenge, OtpChallengeSchema } from '../database/schemas/otp-challenge.schema';
import { LoginEvent, LoginEventSchema } from '../database/schemas/login-event.schema';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { OtpMailer } from './otp-mailer';
import { JwtAuthGuard, RolesGuard } from '../common/guards/auth.guards';
import { MfaModule } from '../mfa/mfa.module';

@Module({
  imports: [
    MfaModule,
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: AuthSession.name, schema: AuthSessionSchema },
      { name: OtpChallenge.name, schema: OtpChallengeSchema },
      { name: LoginEvent.name, schema: LoginEventSchema },
    ]),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('jwtAccessSecret'),
        signOptions: { expiresIn: config.get<string>('jwtAccessExpiresIn', '15m') },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, OtpMailer, JwtAuthGuard, RolesGuard],
  exports: [AuthService, JwtModule, MongooseModule, JwtAuthGuard, RolesGuard],
})
export class AuthModule {}
