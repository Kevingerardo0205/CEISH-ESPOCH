import {
  Entity,
  Column,
  ManyToOne,
  JoinColumn,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { ProtocolOrmEntity } from '../../../../protocols/infrastructure/database/protocol.entity.orm';
import {
  TipoHitoSeguimiento,
  EstadoHitoSeguimiento,
} from '../../../domain/agenda-entregable.enums';

@Entity({ name: 'agenda_entregables', schema: 'seguimiento' })
export class AgendaEntregableOrmEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'protocolo_id' })
  protocoloId!: number;

  @ManyToOne(() => ProtocolOrmEntity)
  @JoinColumn({ name: 'protocolo_id' })
  protocolo!: Relation<ProtocolOrmEntity>;

  @Column({ name: 'tipo_hito', length: 30 })
  tipoHito!: TipoHitoSeguimiento;

  @Column({ name: 'numero_secuencia' })
  numeroSecuencia!: number;

  @Column({ name: 'fecha_vencimiento', type: 'date' })
  fechaVencimiento!: Date;

  @Column({
    name: 'estado',
    length: 30,
    default: EstadoHitoSeguimiento.PENDIENTE,
  })
  estado!: EstadoHitoSeguimiento;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp' })
  updatedAt!: Date;
}
