import { SigepService } from './sigep.service';
import { FilterSigepDto } from './dto/filter-sigep.dto';
export declare class SigepController {
    private readonly service;
    constructor(service: SigepService);
    getMaster(q: FilterSigepDto): Promise<import("./sigep.service").C21MasterRow[]>;
    getDetalle(raw: string, dev: string, q: FilterSigepDto): Promise<import("./sigep.service").FacturaDetalleRow[]>;
}
