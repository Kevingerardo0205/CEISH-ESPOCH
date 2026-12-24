import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { ConvocatoriaOrmEntity } from './convocatoria.orm-entity';
import { ProtocolOrmEntity } from '../../../../protocols/infrastructure/database/protocol.entity.orm';
import { ProtocolVersionOrmEntity } from '../protocol-version.entity.orm';
import {
  AgendaItemType,
  ConvocatoriaItemTipo,
} from '../../../../../shared/enums/agenda-section.enum';

@Unique('uq_convocatoria_protocolos_version', ['convocatoriaId', 'versionId'])
@Entity({ schema: 'evaluacion', name: 'convocatoria_protocolos' })
export class ConvocatoriaProtocoloOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'convocatoria_id', type: 'uuid' })
  convocatoriaId: string;

  tipoPuntoAgenda?: AgendaItemType;

  /** TSK-016-SG08a: clase de ítem (NOT NULL, DEFAULT 'PROTOCOLO' en la base). */
  @Column({
    name: 'item_tipo',
    type: 'varchar',
    length: 30,
    default: ConvocatoriaItemTipo.PROTOCOLO,
  })
  itemTipo: ConvocatoriaItemTipo;

  @Column({ name: 'protocolo_id', type: 'integer', nullable: true })
  protocoloId?: number | null;

  @ManyToOne(() => ProtocolOrmEntity, { nullable: true })
  @JoinColumn({ name: 'protocolo_id' })
  protocolo?: Relation<ProtocolOrmEntity>;

  @Column({ name: 'version_id', type: 'integer', nullable: true })
  versionId?: number | null;

  @ManyToOne(() => ProtocolVersionOrmEntity, { nullable: true })
  @JoinColumn({ name: 'version_id' })
  version?: Relation<ProtocolVersionOrmEntity>;

  /** TSK-016-SG08a: FK a seguimiento.informes_entregados.id; solo en ítems INFORME_SEGUIMIENTO. */
  @Column({ name: 'informe_entregado_id', type: 'integer', nullable: true })
  informeEntregadoId?: number | null;

  /**
   * TSK-016-SG14b (v1.7.57, decisión 137): FK a seguimiento.solicitudes_renovacion.id; solo en
   * ítems SOLICITUD_RENOVACION (CHECK en la base). bigint: TypeORM lo devuelve como texto.
   */
  @Column({ name: 'solicitud_renovacion_id', type: 'bigint', nullable: true })
  solicitudRenovacionId?: string | null;

  @Column({ name: 'orden', type: 'integer' })
  orden: number;

  @Column({
    name: 'fecha_plazo_normativo',
    type: 'timestamptz',
    nullable: true,
  })
  fechaPlazoNormativo?: Date | null;

  @Column({ name: 'dictamen_resultado', type: 'varchar', nullable: true })
  dictamenResultado?: string;

  /** Valor vigente del resultado del pleno (RF-17.1, TSK-015-N08). Escrito junto con el historial. */
  @Column({ name: 'dictamen_motivo', type: 'text', nullable: true })
  dictamenMotivo?: string | null;

  @Column({ name: 'dictamen_observaciones', type: 'text', nullable: true })
  dictamenObservaciones?: string | null;

  @Column({ name: 'dictamen_registrado_por', type: 'integer', nullable: true })
  dictamenRegistradoPor?: number | null;

  @Column({
    name: 'dictamen_registrado_en',
    type: 'timestamptz',
    nullable: true,
  })
  dictamenRegistradoEn?: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @ManyToOne(() => ConvocatoriaOrmEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'convocatoria_id' })
  convocatoria?: Relation<ConvocatoriaOrmEntity>;
}
