import { Controller, Get, Param, Query, Post } from '@nestjs/common';
import { SigepService } from './sigep.service';
import { FilterSigepDto } from './dto/filter-sigep.dto';

// TODO: cuando integres IAM, agrega:
//   import { UseGuards } from '@nestjs/common';
//   import { JwtAuthGuard } from '../auth/jwt-auth.guard';
//   @UseGuards(JwtAuthGuard)

@Controller('sigep/conciliacion')
export class SigepController {
  constructor(private readonly service: SigepService) {}

  @Get('c21')
  getMaster(@Query() q: FilterSigepDto) {
    return this.service.getMaster(
      q.fechaInicial, 
      q.fechaFinal, 
      q.page ?? 1, 
      q.limit ?? 20
    );
  }

  @Get('c21/:raw/:dev/facturas')
  getDetalle(
    @Param('raw') raw: string,
    @Param('dev') dev: string,
    @Query() q: FilterSigepDto,
  ) {
    return this.service.getDetalle(raw, dev, q.fechaInicial, q.fechaFinal);
  }

  @Post('descargar')
  descargar(@Query() q: FilterSigepDto) {
    return this.service.descargarDocumentos(q.fechaInicial, q.fechaFinal);
  }

  @Get('descargar/estado')
  getEstado() {
    return this.service.getEstadoDescarga();
  }
}