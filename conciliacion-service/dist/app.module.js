"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const typeorm_1 = require("@nestjs/typeorm");
const sigep_module_1 = require("./sigep/sigep.module");
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            config_1.ConfigModule.forRoot({ isGlobal: true }),
            typeorm_1.TypeOrmModule.forRootAsync({
                inject: [config_1.ConfigService],
                useFactory: (cfg) => ({
                    type: 'postgres',
                    host: cfg.getOrThrow('DB_HOST'),
                    port: cfg.get('DB_PORT', 5432),
                    username: cfg.getOrThrow('DB_USER'),
                    password: cfg.getOrThrow('DB_PASS'),
                    database: cfg.getOrThrow('DB_NAME'),
                    entities: [],
                    synchronize: false,
                    autoLoadEntities: false,
                    logging: cfg.get('DB_LOGGING', 'false') === 'true',
                    ssl: false,
                }),
            }),
            sigep_module_1.SigepModule,
        ],
    })
], AppModule);
//# sourceMappingURL=app.module.js.map