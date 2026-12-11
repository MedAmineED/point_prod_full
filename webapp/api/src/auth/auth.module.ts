import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AppConfig } from '../config/app-config';
import { AuthController } from './auth.controller';
import { RobotKeyGuard, SessionGuard } from './auth.guards';
import { AuthService } from './auth.service';

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        secret: config.jwtSecret,
        signOptions: { expiresIn: `${config.sessionHours}h` },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, RobotKeyGuard, { provide: APP_GUARD, useClass: SessionGuard }],
  exports: [RobotKeyGuard, AuthService],
})
export class AuthModule {}
