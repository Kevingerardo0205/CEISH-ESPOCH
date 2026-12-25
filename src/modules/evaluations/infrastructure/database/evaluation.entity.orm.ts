import {
  Entity,
  Column,
  ManyToOne,
  JoinColumn,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  Unique,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { EvaluationAssignmentOrmEntity } from './evaluation-assignment.entity.orm';
import { UserOrmEntity } from '../../../auth/infrastructure/database/user.entity.orm';

/** Una sola evaluación por asignación (spec-003 RF-14.19, TSK-015-DT36). */
@Unique('uq_evaluaciones_asignacion', ['assignmentId'])
@Entity({ name: 'evaluaciones', schema: 'evaluacion' })
export class EvaluationOrmEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'asignacion_id' })
  assignmentId!: number;

  @ManyToOne(() => EvaluationAssignmentOrmEntity)
  @JoinColumn({ name: 'asignacion_id' })
  assignment!: Relation<EvaluationAssignmentOrmEntity>;

  @Column({ name: 'aspectos_eticos', type: 'jsonb', nullable: true })
  ethicalAspects?: Record<string, unknown> | null;

  @Column({ name: 'aspectos_metodologicos', type: 'jsonb', nullable: true })
  methodologicalAspects?: Record<string, unknown> | null;

  @Column({ name: 'aspectos_juridicos', type: 'jsonb', nullable: true })
  legalAspects?: Record<string, unknown> | null;

  @Column({ name: 'resultado_id', nullable: true })
  result?: number;

  @Column({ name: 'observaciones', type: 'text', nullable: true })
  observations?: string;

  @Column({ name: 'ruta_informe_pdf', length: 500, nullable: true })
  reportPath?: string;

  @Column({ name: 'ruta_docx', length: 500, nullable: true })
  rutaDocx?: string;

  @Column({ name: 'ruta_pdf', length: 500, nullable: true })
  rutaPdf?: string;

  @CreateDateColumn({ name: 'fecha_evaluacion', type: 'timestamp' })
  evaluationDate!: Date;

  @Column({ name: 'evaluado_por', nullable: true })
  evaluatedByUserId?: number;

  @ManyToOne(() => UserOrmEntity)
  @JoinColumn({ name: 'evaluado_por' })
  evaluatedBy?: Relation<UserOrmEntity>;
}
