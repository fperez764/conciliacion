import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';
import { SigepModule } from './sigep/sigep.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (cfg: ConfigService) => ({
        type: 'postgres',
        host: cfg.getOrThrow<string>('DB_HOST'),
        port: cfg.get<number>('DB_PORT', 5432),
        username: cfg.getOrThrow<string>('DB_USER'),
        password: cfg.getOrThrow<string>('DB_PASS'),
        database: cfg.getOrThrow<string>('DB_NAME'),
        entities: [],
        synchronize: false,
        autoLoadEntities: false,
        logging: cfg.get('DB_LOGGING', 'false') === 'true',
      }),
    }),
    //  Servir los PDFs de la carpeta /app/descargas en la ruta /descargas
    ServeStaticModule.forRoot({
      rootPath: join(process.cwd(), 'descargas'),
      serveRoot: '/descargas',
      serveStaticOptions: {
        index: false, 
        fallthrough: false,
      },
    }),
    SigepModule,
  ],
})
export class AppModule {}