import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemParamOrmEntity } from './infrastructure/database/system-param.entity.orm';
import { SystemParamsService } from './application/services/system-params.service';
import { GetSystemParamsUseCase } from './application/use-cases/get-system-params.use-case';
import { UpdateSystemParamUseCase } from './application/use-cases/update-system-param.use-case';
import { SistemaController } from './infrastructure/controllers/sistema.controller';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([SystemParamOrmEntity])],
  controllers: [SistemaController],
  providers: [
    SystemParamsService,
    GetSystemParamsUseCase,
    UpdateSystemParamUseCase,
  ],
  exports: [SystemParamsService],
})
export class SistemaModule {}
