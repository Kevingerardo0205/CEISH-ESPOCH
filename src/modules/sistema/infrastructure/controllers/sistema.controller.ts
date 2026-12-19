import {
  Controller,
  Get,
  Put,
  Param,
  Body,
  HttpStatus,
  UseGuards,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../../../shared/guards/roles.guard';
import { PermissionsGuard } from '../../../../shared/guards/permissions.guard';
import { Roles } from '../../../../shared/decorators/roles.decorator';
import { Permissions } from '../../../../shared/decorators/permissions.decorator';
import { Permission } from '../../../../shared/enums/permission.enum';
import { RoleCode } from '../../../auth/domain/enums/role.enum';
import {
  GetSystemParamsUseCase,
  SystemParamRow,
} from '../../application/use-cases/get-system-params.use-case';
import {
  UpdateSystemParamUseCase,
  UpdateParamResult,
} from '../../application/use-cases/update-system-param.use-case';
import { UpdateSystemParamDto } from '../../application/dtos/update-system-param.dto';
import type { Request } from 'express';

@ApiTags('sistema')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
@Roles(RoleCode.SECRETARIA)
@Permissions(Permission.CONFIG_PARAMETROS)
@Controller('sistema')
export class SistemaController {
  constructor(
    private readonly getParams: GetSystemParamsUseCase,
    private readonly updateParam: UpdateSystemParamUseCase,
  ) {}

  @Get('parametros')
  @ApiOperation({ summary: 'Lista todos los parámetros del sistema' })
  @ApiOkResponse({ description: 'Lista de parámetros' })
  async getParametros(): Promise<{
    statusCode: number;
    message: string;
    data: SystemParamRow[];
  }> {
    const data = await this.getParams.execute();
    return {
      statusCode: HttpStatus.OK,
      message: 'Parámetros obtenidos exitosamente.',
      data,
    };
  }

  @Put('parametros/:clave')
  @ApiOperation({ summary: 'Actualiza un parámetro del sistema' })
  @ApiOkResponse({ description: 'Parámetro actualizado' })
  async updateParametro(
    @Param('clave') clave: string,
    @Body() dto: UpdateSystemParamDto,
    @Req() req: Request,
  ): Promise<{
    statusCode: number;
    message: string;
    data: UpdateParamResult;
  }> {
    const user = req.user as { id: number };
    const { changed, result } = await this.updateParam.execute(
      clave,
      dto.valor,
      user.id,
      req.ip,
    );
    return {
      statusCode: HttpStatus.OK,
      message: changed
        ? 'Parámetro actualizado exitosamente.'
        : 'El valor no cambió.',
      data: result,
    };
  }
}
