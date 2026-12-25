import { Entity, Column, ManyToMany, JoinTable, OneToOne } from 'typeorm';
import type { Relation } from 'typeorm';
import { RoleOrmEntity } from './role.entity.orm';
import { InvestigatorProfileOrmEntity } from './investigator-profile.entity.orm';
import { BaseOrmEntity } from '../../../../shared/db/base.entity.orm';

@Entity({ name: 'usuarios', schema: 'catalogos' })
export class UserOrmEntity extends BaseOrmEntity {
  @Column({ name: 'cedula', unique: true, length: 20 })
  nationalId!: string;

  @Column({ name: 'nombres_completos', length: 200 })
  fullName!: string;

  @Column({ name: 'email_institucional', unique: true, length: 100 })
  institutionalEmail!: string;

  @Column({ name: 'password_hash', length: 255, select: false, nullable: true })
  passwordHash?: string;

  @Column({ name: 'activo', default: true })
  isActive!: boolean;

  @Column({ name: 'intentos_fallidos', default: 0 })
  failedAttempts!: number;

  @Column({ name: 'bloqueado_hasta', type: 'timestamptz', nullable: true })
  blockedUntil: Date | null = null;

  @Column({
    name: 'refresh_token_hash',
    type: 'varchar',
    length: 255,
    nullable: true,
    select: false,
  })
  refreshTokenHash?: string | null;

  @Column({
    name: 'ultimo_acceso',
    type: 'timestamptz',
    nullable: true,
    select: false,
  })
  lastAccess?: Date | null;

  @Column({ name: 'email_verificado', default: false })
  isEmailVerified!: boolean;

  @Column({
    name: 'token_confirmacion_hash',
    type: 'varchar',
    length: 255,
    nullable: true,
    select: false,
  })
  confirmationTokenHash?: string | null;

  @Column({
    name: 'token_confirmacion_expira',
    type: 'timestamptz',
    nullable: true,
    select: false,
  })
  confirmationTokenExpires?: Date | null;

  @Column({
    name: 'token_confirmacion_intentos',
    type: 'smallint',
    default: 0,
    select: false,
  })
  confirmationTokenAttempts?: number;

  @Column({
    name: 'token_recuperacion_hash',
    type: 'varchar',
    length: 255,
    nullable: true,
    select: false,
  })
  resetPasswordTokenHash?: string | null;

  @Column({
    name: 'token_recuperacion_expira',
    type: 'timestamptz',
    nullable: true,
    select: false,
  })
  resetPasswordExpires?: Date | null;

  @Column({
    name: 'token_recuperacion_intentos',
    type: 'smallint',
    default: 0,
    select: false,
  })
  resetPasswordTokenAttempts?: number;

  @OneToOne(() => InvestigatorProfileOrmEntity, (profile) => profile.user)
  investigatorProfile?: Relation<InvestigatorProfileOrmEntity>;

  @ManyToMany(() => RoleOrmEntity)
  @JoinTable({
    name: 'usuarios_roles',
    schema: 'catalogos',
    joinColumn: { name: 'usuario_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'rol_id', referencedColumnName: 'id' },
  })
  roles!: Relation<RoleOrmEntity>[];
}
