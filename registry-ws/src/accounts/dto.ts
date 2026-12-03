import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, TransformFnParams } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsMongoId,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { CLAIM_REQUEST_STATES } from '../models';
import type { ClaimRequestState } from '../models';
import { cleanName } from './text';

const clean = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' && value.length <= 1000 ? cleanName(value) : value;
const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Present but null is refused, so a null never reaches the database. */
const IfSent = () => ValidateIf((_, value) => value !== undefined);

export class UpdateAccountDto {
  @ApiPropertyOptional({ maxLength: 120 })
  @IfSent()
  @Transform(clean)
  @IsString()
  @Length(1, 120)
  name?: string;

  @ApiPropertyOptional()
  @IfSent()
  @IsBoolean()
  showName?: boolean;

  @ApiPropertyOptional({ enum: ['immediate', 'daily', 'off'] })
  @IfSent()
  @IsIn(['immediate', 'daily', 'off'])
  alerts?: 'immediate' | 'daily' | 'off';

  @ApiPropertyOptional({ maxLength: 254, description: 'An empty string removes the address.' })
  @ValidateIf((_, value) => value !== undefined && value !== '')
  @Transform(trim)
  @IsString()
  @MaxLength(254)
  @IsEmail()
  email?: string;
}

export class ConfirmEmailDto {
  @ApiProperty({ maxLength: 43 })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, { message: 'This link is not complete.' })
  token!: string;
}

export class ClaimDto {
  @ApiProperty({ type: [String], maxItems: 100 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(/^[A-Za-z0-9_-]{1,64}$/, { each: true })
  ids!: string[];
}

export class CreateTokenDto {
  @ApiProperty({ maxLength: 60 })
  @Transform(clean)
  @IsString()
  @Length(1, 60)
  name!: string;

  @ApiProperty({ minimum: 1, maximum: 90 })
  @IsInt()
  @Min(1)
  @Max(90)
  days!: number;
}

export class IdParamDto {
  @ApiProperty()
  @IsMongoId()
  id!: string;
}

export class TokenDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() expiresAt!: string;
  @ApiProperty({ type: String, nullable: true }) lastUsedAt!: string | null;
}
export class NewTokenDto extends TokenDto {
  @ApiProperty({ description: 'Shown once.' }) token!: string;
}

export class JournalRefDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
}
export class LinkedLoginDto {
  @ApiProperty() provider!: string;
  @ApiProperty() linkedAt!: string;
  @ApiProperty() issuer!: string;
  @ApiProperty({ description: 'With the issuer, the sign-in id that admins are named by.' })
  subject!: string;
}
export class AccountDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() showName!: boolean;
  @ApiPropertyOptional() orcid?: string;
  @ApiPropertyOptional() email?: string;
  @ApiProperty() emailConfirmed!: boolean;
  @ApiProperty({ enum: ['immediate', 'daily', 'off'] }) alerts!: 'immediate' | 'daily' | 'off';
  @ApiProperty({ type: [LinkedLoginDto] }) identities!: LinkedLoginDto[];
  @ApiProperty() isAdmin!: boolean;
  @ApiProperty({ type: [JournalRefDto] }) curatorOf!: JournalRefDto[];
}
export class MeDto {
  @ApiProperty({ type: AccountDto, nullable: true }) account!: AccountDto | null;
  @ApiPropertyOptional() csrfToken?: string;
}

export class ClaimableDto {
  @ApiProperty() id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() authors!: string;
  @ApiProperty() journal!: string;
  @ApiProperty() year!: string;
  @ApiProperty() doi!: string;
  @ApiProperty() published!: boolean;
}
export class ClaimResultDto {
  @ApiProperty({ type: [String] }) claimed!: string[];
  @ApiProperty({ type: [String] }) refused!: string[];
}

/** For administrators only. The one place another person's address is shown. */
export class AdminAccountDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiPropertyOptional() orcid?: string;
  @ApiPropertyOptional() email?: string;
  @ApiProperty() emailConfirmed!: boolean;
  @ApiProperty() suspended!: boolean;
  @ApiProperty({ type: [String] }) providers!: string[];
  @ApiProperty() createdAt!: string;
  @ApiProperty({ type: String, nullable: true }) lastLoginAt!: string | null;
  @ApiProperty() isAdmin!: boolean;
  @ApiProperty({ type: [JournalRefDto] }) curatorOf!: JournalRefDto[];
  @ApiProperty({ description: 'Entries this person owns.' }) entries!: number;
}

/** A login of another person. Shown on the page of that account only. */
export class AdminLoginDto extends LinkedLoginDto {
  @ApiProperty({ description: 'False when this server did not add the login.' }) valid!: boolean;
}

export class CreateClaimRequestDto {
  @ApiProperty({ description: 'The short id of a released entry.', maxLength: 64 })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/, { message: 'We could not find this entry.' })
  entryId!: string;

  @ApiPropertyOptional({ maxLength: 1000, description: 'Shown to the admin who decides.' })
  @IfSent()
  @IsString()
  @MaxLength(1000)
  message?: string;
}

export class ClaimRequestEntryRefDto {
  @ApiProperty() id!: string;
  @ApiProperty() title!: string;
}

/** A person's own request. */
export class MyClaimRequestDto {
  @ApiProperty() id!: string;
  @ApiProperty({ type: ClaimRequestEntryRefDto }) entry!: ClaimRequestEntryRefDto;
  @ApiProperty({ enum: CLAIM_REQUEST_STATES }) state!: ClaimRequestState;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: Date;
  @ApiPropertyOptional({ type: String, format: 'date-time' }) decidedAt?: Date;
  @ApiPropertyOptional({ description: 'Why the request was declined.' }) reason?: string;
}

export class ClaimPersonDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
}

export class ClaimRequesterDto extends ClaimPersonDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'From a direct ORCID login with a valid signature, or null.',
  })
  orcid!: string | null;
}

export class ClaimRequestEntryDto extends ClaimRequestEntryRefDto {
  @ApiProperty() authors!: string;
  @ApiProperty({ type: ClaimPersonDto, nullable: true }) owner!: ClaimPersonDto | null;
  @ApiProperty() locked!: boolean;
  @ApiProperty() removed!: boolean;
}

/** Hints for the admin who decides. They decide nothing. */
export class ClaimHintsDto {
  @ApiProperty({ description: "The last word of the person's name is a word of the author list." })
  nameInAuthors!: boolean;
  @ApiProperty({ description: "The verified iD is one of the paper's author iDs." })
  orcidInAuthors!: boolean;
  @ApiProperty({ description: 'The verified iD is the one the first Registry recorded.' })
  orcidIsV1Owner!: boolean;
}

/** For admins. */
export class ClaimRequestDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: CLAIM_REQUEST_STATES }) state!: ClaimRequestState;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: Date;
  @ApiProperty() message!: string;
  @ApiPropertyOptional({ type: String, format: 'date-time' }) decidedAt?: Date;
  @ApiPropertyOptional({ type: ClaimPersonDto }) decidedBy?: ClaimPersonDto;
  @ApiPropertyOptional() reason?: string;
  @ApiProperty({ type: ClaimRequesterDto }) requester!: ClaimRequesterDto;
  @ApiProperty({ type: ClaimRequestEntryDto, nullable: true }) entry!: ClaimRequestEntryDto | null;
  @ApiProperty({ type: ClaimHintsDto }) hints!: ClaimHintsDto;
}
