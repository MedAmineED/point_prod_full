import { Type } from 'class-transformer';
import {
  IsArray, IsIn, IsInt, IsISO8601, IsNumber, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested,
} from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class SourceDto {
  @IsString() name: string;
  @IsIn(['success', 'failed']) status: 'success' | 'failed';
  @IsOptional() @IsInt() rows?: number;
  @IsOptional() @IsString() error?: string;
}

export class SaleDto {
  @IsString() externalId: string;
  @IsString() agentName: string;
  @IsString() opportunityName: string;
  @Matches(DAY) date: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() recordType?: string;
  @IsOptional() @IsString() offer?: string;
  @IsOptional() @IsString() provider?: string;
  @IsOptional() @IsString() stage?: string;
  /** Salesforce account record id (sent by the B2B job only). */
  @IsOptional() @IsString() @MaxLength(32) accountId?: string;
}

export class LeadDto {
  @IsString() agentEmail: string;
  @IsInt() @Min(0) leads: number;
  @Matches(DAY) date: string;
}

/** Calls handled per agent on one Diabolocom queue (B2B). */
export class QueueLeadDto {
  @IsString() agentEmail: string;
  @IsString() @MaxLength(191) queue: string;
  @IsInt() @Min(0) leads: number;
  @Matches(DAY) date: string;
}

export class KpiDto {
  @IsString() key: string;
  /** Null when the source has no data. */
  @IsOptional() @IsNumber() value: number | null;
  @Matches(DAY) date: string;
}

export class StartRunDto {
  @IsString() activity: string;
  @IsOptional() @IsString() trigger?: string;
  @IsOptional() @IsString() host?: string;
  @IsOptional() @IsISO8601() startedAt?: string;
}

export class FailRunDto {
  @IsString() message: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => SourceDto) sources?: SourceDto[];
}

export class IngestDto {
  @IsString() activity: string;
  @IsString() team: string;
  @IsOptional() @IsInt() runId?: number;
  @IsOptional() @IsString() trigger?: string;
  @IsOptional() @IsString() host?: string;
  @IsOptional() @IsISO8601() startedAt?: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => SourceDto) sources: SourceDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => SaleDto) sales: SaleDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => LeadDto) leads: LeadDto[];
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => KpiDto) kpis?: KpiDto[];
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => QueueLeadDto) queueLeads?: QueueLeadDto[];
}
