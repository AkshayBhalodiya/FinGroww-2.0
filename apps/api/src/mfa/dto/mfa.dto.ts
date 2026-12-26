import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class MfaCodeDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Authenticator code must be 6 digits' })
  code!: string;
}

export class MfaDisableDto {
  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password!: string;

  @ApiProperty({ description: 'Authenticator code or an unused recovery code' })
  @IsString()
  @MinLength(6)
  @MaxLength(16)
  code!: string;
}
