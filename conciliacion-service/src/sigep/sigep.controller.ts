import { Controller, Get, Param, Query, Post, UseInterceptors, UploadedFile } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { SigepService } from './sigep.service';
import { FilterSigepDto } from './dto/filter-sigep.dto';

@Controller('sigep/conciliacion')
export class SigepController {
  constructor(private readonly service: SigepService) {}

  @Get('c21')
  getMaster(@Query() q: FilterSigepDto) {
    return this.service.getMaster(q.fechaInicial, q.fechaFinal, q.page, q.limit);
  }

  @Get('c21/:raw/:dev/facturas')
  getDetalle(
    @Param('raw') raw: string,
    @Param('dev') dev: string,
  ) {
    return this.service.getDetalle(raw, dev);
  }

  @Post('descargar')
  descargar(@Query() q: FilterSigepDto) {
    return this.service.descargarDocumentos(q.fechaInicial, q.fechaFinal);
  }

  @Post('reintentar')
  reintentar(@Query() q: FilterSigepDto) {
    return this.service.reintentarDescargas(q.fechaInicial, q.fechaFinal);
  }

  @Get('descargar/estado')
  getEstado() {
    return this.service.getEstadoDescarga();
  }

  @Post('unificar')
  unificar(
    @Query('raw') raw: string,
    @Query('dev') dev: string,
    @Query() q: FilterSigepDto,
  ) {
    return this.service.unificarPdfs(raw, dev, q.fechaInicial, q.fechaFinal);
  }

  @Post('descargar-facturas-excel')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: './uploads', // Se creará en el contenedor
        filename: (req, file, cb) => {
          const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
          cb(null, `excel-${uniqueSuffix}${extname(file.originalname)}`);
        },
      }),
    }),
  )
  subirExcelYDescargar(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new Error('No se recibió ningún archivo');
    return this.service.descargarFacturasDesdeExcel(file.path);
  }
}