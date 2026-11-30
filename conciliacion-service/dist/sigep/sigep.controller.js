"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SigepController = void 0;
const common_1 = require("@nestjs/common");
const sigep_service_1 = require("./sigep.service");
const filter_sigep_dto_1 = require("./dto/filter-sigep.dto");
let SigepController = class SigepController {
    constructor(service) {
        this.service = service;
    }
    getMaster(q) {
        return this.service.getMaster(q.fechaInicial, q.fechaFinal);
    }
    getDetalle(raw, dev, q) {
        return this.service.getDetalle(raw, dev, q.fechaInicial, q.fechaFinal);
    }
};
exports.SigepController = SigepController;
__decorate([
    (0, common_1.Get)('c21'),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [filter_sigep_dto_1.FilterSigepDto]),
    __metadata("design:returntype", void 0)
], SigepController.prototype, "getMaster", null);
__decorate([
    (0, common_1.Get)('c21/:raw/:dev/facturas'),
    __param(0, (0, common_1.Param)('raw')),
    __param(1, (0, common_1.Param)('dev')),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, filter_sigep_dto_1.FilterSigepDto]),
    __metadata("design:returntype", void 0)
], SigepController.prototype, "getDetalle", null);
exports.SigepController = SigepController = __decorate([
    (0, common_1.Controller)('sigep/conciliacion'),
    __metadata("design:paramtypes", [sigep_service_1.SigepService])
], SigepController);
//# sourceMappingURL=sigep.controller.js.map