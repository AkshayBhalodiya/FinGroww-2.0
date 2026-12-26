import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { IpoController } from './ipo.controller';
import { IpoService } from './ipo.service';

@Module({ imports: [AuthModule], controllers: [IpoController], providers: [IpoService], exports: [IpoService] })
export class IpoModule {}
