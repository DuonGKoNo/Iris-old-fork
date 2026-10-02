import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuthGuard, AuthRequest } from '../auth/auth.guard';
import {
  AssistantChatInputDto,
  AssistantChatResponseDto,
  AssistantConversationDetailDto,
  AssistantConversationSummaryDto,
  AssistantExecuteInputDto,
  AssistantExecuteResponseDto,
  ExtractFileInputDto,
  ExtractFileResponseDto,
  RenameConversationInputDto,
} from './assistant.dto';
import { AssistantService } from './assistant.service';

@ApiTags('assistant')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get('conversations')
  @ApiQuery({ name: 'role_mode', enum: ['STUDENT', 'INSTRUCTOR', 'ADMIN'], required: false })
  @ApiOkResponse({ type: [AssistantConversationSummaryDto] })
  listConversations(
    @Query('role_mode') roleMode: string | undefined,
    @Req() req: AuthRequest
  ) {
    const mode = (roleMode || 'STUDENT').toUpperCase();
    if (mode !== 'STUDENT' && mode !== 'INSTRUCTOR' && mode !== 'ADMIN') {
      throw new BadRequestException('role_mode không hợp lệ.');
    }
    return this.assistant.listConversations(mode, req.principal);
  }

  @Get('conversations/:id')
  @ApiOkResponse({ type: AssistantConversationDetailDto })
  getConversation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthRequest
  ) {
    return this.assistant.getConversation(id, req.principal);
  }

  @Patch('conversations/:id')
  @ApiOkResponse({ type: AssistantConversationSummaryDto })
  renameConversation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() input: RenameConversationInputDto,
    @Req() req: AuthRequest
  ) {
    return this.assistant.renameConversation(id, input.title, req.principal);
  }

  @Delete('conversations/:id')
  @HttpCode(200)
  deleteConversation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthRequest
  ) {
    return this.assistant.deleteConversation(id, req.principal);
  }

  @Post('chat')
  @HttpCode(200)
  @ApiOkResponse({ type: AssistantChatResponseDto })
  chat(@Body() input: AssistantChatInputDto, @Req() req: AuthRequest) {
    const controller = new AbortController();
    req.on('close', () => {
      if (!req.readableEnded) controller.abort();
    });
    return this.assistant.chat(input, req.principal, controller.signal);
  }

  @Post('execute')
  @HttpCode(200)
  @ApiOkResponse({ type: AssistantExecuteResponseDto })
  execute(@Body() input: AssistantExecuteInputDto, @Req() req: AuthRequest) {
    return this.assistant.executeProposal(input, req.principal);
  }

  @Post('extract-file')
  @HttpCode(200)
  @ApiOkResponse({ type: ExtractFileResponseDto })
  extractFile(@Body() input: ExtractFileInputDto) {
    return this.assistant.extractFile(input.name, input.base64);
  }
}
