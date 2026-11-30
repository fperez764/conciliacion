import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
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
        // No hay entidades (usamos SQL crudo), pero TypeORM exige esta opción
        entities: [],
        synchronize: false,
        autoLoadEntities: false,
        logging: cfg.get('DB_LOGGING', 'false') === 'true',
        ssl: false,
      }),
    }),

    SigepModule,
  ],
})
export class AppModule {}