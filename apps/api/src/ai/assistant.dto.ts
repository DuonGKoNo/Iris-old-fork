import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsObject, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateNested } from 'class-validator';

export class AssistantHistoryItemDto {
  @ApiProperty({ enum: ['user', 'assistant'] })
  @IsIn(['user', 'assistant'])
  role!: 'user' | 'assistant';

  @ApiProperty()
  @IsString()
  @MaxLength(8000)
  content!: string;
}

export class AssistantAttachmentDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(60000)
  content!: string;
}

export class AssistantChatInputDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  conversation_id?: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  conversation_title?: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  message!: string;

  @ApiProperty({ enum: ['STUDENT', 'INSTRUCTOR', 'ADMIN'] })
  @IsIn(['STUDENT', 'INSTRUCTOR', 'ADMIN'])
  role_mode!: 'STUDENT' | 'INSTRUCTOR' | 'ADMIN';

  @ApiPropertyOptional({ type: [AssistantHistoryItemDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => AssistantHistoryItemDto)
  history?: AssistantHistoryItemDto[];

  @ApiPropertyOptional({ type: AssistantAttachmentDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => AssistantAttachmentDto)
  attachment?: AssistantAttachmentDto;
}

export class AssistantSuggestedCourseDto {
  @ApiProperty() id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() tag!: string;
  @ApiProperty() avg_rating!: number;
  @ApiProperty() like_count!: number;
  @ApiProperty() user_enrolled!: boolean;
}

export class AssistantProposalDto {
  @ApiProperty({
    enum: ['CREATE_COURSE', 'UPDATE_COURSE', 'CREATE_QUIZ', 'CREATE_ANNOUNCEMENT', 'LOCK_USER', 'UNLOCK_USER', 'LOCK_COURSE', 'UNLOCK_COURSE'],
  })
  type!: 'CREATE_COURSE' | 'UPDATE_COURSE' | 'CREATE_QUIZ' | 'CREATE_ANNOUNCEMENT' | 'LOCK_USER' | 'UNLOCK_USER' | 'LOCK_COURSE' | 'UNLOCK_COURSE';

  @ApiProperty()
  summary!: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  payload!: Record<string, unknown>;
}

export class AssistantChatResponseDto {
  @ApiProperty({ format: 'uuid' }) conversation_id!: string;
  @ApiProperty({ format: 'uuid' }) message_id!: string;
  @ApiProperty() reply!: string;
  @ApiProperty() provider!: string;
  @ApiPropertyOptional({ type: [AssistantSuggestedCourseDto] }) suggested_courses?: AssistantSuggestedCourseDto[];
  @ApiPropertyOptional({ type: AssistantProposalDto, nullable: true }) proposal?: AssistantProposalDto | null;
}

export class AssistantConversationSummaryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ enum: ['STUDENT', 'INSTRUCTOR', 'ADMIN'] }) role_mode!: 'STUDENT' | 'INSTRUCTOR' | 'ADMIN';
  @ApiProperty({ format: 'date-time' }) updated_at!: string;
  @ApiProperty() message_count!: number;
}

export class AssistantMessageDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: ['user', 'assistant'] }) role!: 'user' | 'assistant';
  @ApiProperty() text!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) attachment_name?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) provider?: string | null;
  @ApiPropertyOptional({ type: [AssistantSuggestedCourseDto] }) suggested_courses?: AssistantSuggestedCourseDto[];
  @ApiPropertyOptional({ type: AssistantProposalDto, nullable: true }) proposal?: AssistantProposalDto | null;
  @ApiPropertyOptional({ type: String, nullable: true }) executed_message?: string | null;
  @ApiProperty({ format: 'date-time' }) created_at!: string;
}

export class AssistantConversationDetailDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ enum: ['STUDENT', 'INSTRUCTOR', 'ADMIN'] }) role_mode!: 'STUDENT' | 'INSTRUCTOR' | 'ADMIN';
  @ApiProperty({ format: 'date-time' }) updated_at!: string;
  @ApiProperty({ type: [AssistantMessageDto] }) messages!: AssistantMessageDto[];
}

export class RenameConversationInputDto {
  @ApiProperty({ minLength: 1, maxLength: 120 })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title!: string;
}

export class AssistantExecuteInputDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  message_id?: string;

  @ApiProperty({
    enum: ['CREATE_COURSE', 'UPDATE_COURSE', 'CREATE_QUIZ', 'CREATE_ANNOUNCEMENT', 'LOCK_USER', 'UNLOCK_USER', 'LOCK_COURSE', 'UNLOCK_COURSE'],
  })
  @IsIn(['CREATE_COURSE', 'UPDATE_COURSE', 'CREATE_QUIZ', 'CREATE_ANNOUNCEMENT', 'LOCK_USER', 'UNLOCK_USER', 'LOCK_COURSE', 'UNLOCK_COURSE'])
  type!: 'CREATE_COURSE' | 'UPDATE_COURSE' | 'CREATE_QUIZ' | 'CREATE_ANNOUNCEMENT' | 'LOCK_USER' | 'UNLOCK_USER' | 'LOCK_COURSE' | 'UNLOCK_COURSE';

  @ApiProperty({ type: 'object', additionalProperties: true })
  @IsObject()
  payload!: Record<string, unknown>;
}

export class AssistantExecuteResponseDto {
  @ApiProperty() success!: boolean;
  @ApiProperty() message!: string;
  @ApiPropertyOptional() resource_id?: string;
}

export class ExtractFileInputDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(8000000)
  base64!: string;
}

export class ExtractFileResponseDto {
  @ApiProperty() name!: string;
  @ApiProperty() content!: string;
}
