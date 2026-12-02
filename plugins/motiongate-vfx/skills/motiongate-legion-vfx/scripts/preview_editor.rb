#!/usr/bin/env ruby
# frozen_string_literal: true

require 'optparse'
require 'securerandom'
require 'webrick'
require_relative 'preview_project'
require_relative 'preview_reference'

module MotionGate
  class EditorServlet < WEBrick::HTTPServlet::AbstractServlet
    STATIC = {'/' => ['index.html', 'text/html; charset=utf-8'],
              '/style.css' => ['style.css', 'text/css; charset=utf-8'],
              '/editor.js' => ['editor.js', 'text/javascript; charset=utf-8']}.freeze
    CONTENT = 'application/json; charset=utf-8'

    def initialize(server, project, reference, host, token)
      super(server)
      @project = project
      @reference = reference
      @host = host
      @token = token
    end

    def service(request, response)
      response['Cache-Control'] = 'no-store'
      response['X-Content-Type-Options'] = 'nosniff'
      response['Content-Security-Policy'] = "default-src 'self'; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"
      response['Cross-Origin-Resource-Policy'] = 'same-origin'
      return json(response, 403, 'error' => 'Недопустимый адрес') unless request['host'] == @host

      case request.request_method
      when 'GET', 'HEAD' then get(request, response)
      when 'POST' then post(request, response)
      else json(response, 405, 'error' => 'Метод не поддерживается')
      end
    rescue Conflict => error
      json(response, 409, 'error' => error.message)
    rescue InvalidEdit, JSON::ParserError, KeyError, ArgumentError, TypeError => error
      json(response, 400, 'error' => error.message)
    rescue RenderFailure, SystemCallError => error
      warn error
      json(response, 500, 'error' => 'Ошибка рендера. Подробности в терминале.')
    end

    private

    def json(response, status, payload)
      response.status = status
      response['Content-Type'] = CONTENT
      response.body = JSON.generate(payload)
    end

    def get(request, response)
      path = request.path
      if STATIC.key?(path)
        file, media_type = STATIC.fetch(path)
        deliver(request, response, File.join(EDITOR, file), media_type)
      elsif path.start_with?('/fonts/') && (face = PreviewLook::TYPEFACES[path.delete_prefix('/fonts/')])
        deliver(request, response, File.join(PreviewLook::ASSETS, face.fetch('file')), 'font/ttf')
      elsif path == '/api/project'
        json(response, 200, @project.state_for_ui.merge('token' => @token))
      elsif %w[/export/timeline.json /export/captions.json].include?(path)
        key = File.basename(path, '.json')
        json(response, 200, @project.sidecar(key))
      elsif (export = %r{\A/api/export/([a-f0-9]{24})\z}.match(path)) &&
            (status = @project.export_status(export[1]))
        json(response, 200, status)
      elsif (export = %r{\A/export/video/([a-f0-9]{24})\.mp4\z}.match(path)) &&
            (file = @project.export_file(export[1]))
        response['Content-Disposition'] = 'attachment; filename="motiongate.mp4"'
        deliver(request, response, file, 'video/mp4')
      elsif (archive = %r{\A/api/archive/([a-f0-9]{24})\z}.match(path)) &&
            (status = @project.archive_status(archive[1]))
        json(response, 200, status)
      elsif (archive = %r{\A/export/project/([a-f0-9]{24})\.zip\z}.match(path)) &&
            (file = @project.archive_file(archive[1]))
        response['Content-Disposition'] = 'attachment; filename="motiongate-project.zip"'
        deliver(request, response, file, 'application/zip')
      elsif (focus = %r{\A/focus-image/(\d+)/(\d+)\z}.match(path)) &&
            (asset = @project.focus_source(focus[1].to_i, focus[2].to_i))
        deliver(request, response, *asset)
      elsif path == '/source.mp4'
        deliver(request, response, @project.source_for_ui, 'video/mp4')
      elsif path == '/favicon.ico'
        response.status = 204
      elsif (match = %r{\A/media/([a-f0-9]{24})\.(mp4|json)\z}.match(path)) &&
            (file = @project.preview_file(match[1], match[2]))
        deliver(request, response, file, match[2] == 'mp4' ? 'video/mp4' : CONTENT)
      else
        json(response, 404, 'error' => 'Файл не найден')
      end
    end

    def post(request, response)
      received = request['x-motiongate-token'].to_s
      trusted = request['origin'] == "http://#{@host}" && received.bytesize == @token.bytesize &&
                received.bytes.zip(@token.bytes).reduce(0) { |diff, (left, right)| diff | (left ^ right) }.zero?
      return json(response, 403, 'error' => 'Недопустимый источник') unless trusted

      if %w[/api/media/upload /api/reference/scan].include?(request.path)
        unless request['content-type'] == 'application/octet-stream' &&
               request.content_length.to_i.between?(1, PreviewSequence::MAX_UPLOAD)
          raise InvalidEdit, 'Выберите медиафайл до 250 МБ'
        end
        extension = request['x-motiongate-extension'].to_s
        read = ->(append) { request.body { |chunk| append.call(chunk) } }
        info = if request.path == '/api/reference/scan'
                 @reference.scan(extension, &read)
               else
                 @project.upload_media(extension, &read)
               end
        return json(response, 201, info)
      end

      limit = if %w[/api/graphics/upload /api/vfx/image].include?(request.path)
                PreviewAssets::MAX_REQUEST
              elsif request.path == '/api/edit'
                2 * 1024 * 1024
              else
                32_768
              end
      unless request['content-type'].to_s.split(';').first == 'application/json' &&
             request.content_length.to_i.between?(1, limit)
        raise InvalidEdit, 'Неверный формат запроса или превышен размер файла'
      end

      data = JSON.parse(request.body)
      raise InvalidEdit, 'Ожидается объект JSON' unless data.is_a?(Hash)

      case request.path
      when '/api/vfx/image'
        json(response, 201, @project.upload_vfx_image(data.fetch('revision'), data))
      when '/api/graphics/upload', '/api/graphics/generate'
        json(response, 200, @project.attach_graphic(data.fetch('revision'), data,
                                                    generate: request.path.end_with?('/generate')))
      when '/api/edit'
        edit = data.fetch('edit')
        raise InvalidEdit, 'Ожидается объект правки' unless edit.is_a?(Hash)

        json(response, 200, @project.edit(data.fetch('revision'), edit))
      when '/api/reference/color'
        json(response, 200, @project.match_color(data.fetch('revision'), data.fetch('color'), data['clip']))
      when '/api/reference/plan'
        json(response, 200, @project.reference_plan(data.fetch('revision'), data))
      when '/api/audio-analysis'
        json(response, 200, @project.audio_analysis(data.fetch('revision')))
      when '/api/archive'
        json(response, 202, @project.archive(data.fetch('revision')))
      when '/api/recover'
        json(response, 200, @project.recover(data.fetch('revision'), data.fetch('checkpoint')))
      when '/api/export'
        json(response, 202, @project.export(data.fetch('revision'), data))
      when '/api/redo'
        json(response, 200, @project.redo(data.fetch('revision')))
      when '/api/undo'
        json(response, 200, @project.undo(data.fetch('revision')))
      when '/api/preview'
        json(response, 200, @project.preview(data.fetch('chunk'), data.fetch('view', 'after')))
      else
        json(response, 404, 'error' => 'Маршрут не найден')
      end
    end

    def deliver(request, response, file, media_type)
      length = File.size(file)
      first, last = 0, length - 1
      if media_type == 'video/mp4'
        response['Accept-Ranges'] = 'bytes'
        if (range = request['range'])
          first, last = byte_range(range, length)
          unless first
            response.status = 416
            response['Content-Range'] = "bytes */#{length}"
            return
          end

          response.status = 206
          response['Content-Range'] = "bytes #{first}-#{last}/#{length}"
        end
      end
      response['Content-Type'] = media_type
      response['Content-Length'] = (last - first + 1).to_s
      response.body = proc do |socket|
        File.open(file, 'rb') do |input|
          input.seek(first)
          IO.copy_stream(input, socket, last - first + 1)
        end
      end
    end

    def byte_range(value, length)
      match = /\Abytes=(\d{0,15})-(\d{0,15})\z/.match(value)
      return unless match && (!match[1].empty? || !match[2].empty?)

      first = match[1].empty? ? [length - match[2].to_i, 0].max : match[1].to_i
      last = match[1].empty? || match[2].empty? ? length - 1 : [match[2].to_i, length - 1].min
      [first, last] if first <= last
    end
  end

  def self.launch(args)
    options = {width: 540, port: 8794, open: true, python: ENV.fetch('MOTIONGATE_PYTHON', 'python3')}
    parser = OptionParser.new do |opts|
      opts.banner = 'Usage: ruby scripts/preview_editor.rb --project FILE [--input FILE --mask FILE] [options]'
      %i[input mask project timeline captions config].each { |key| opts.on("--#{key} FILE") { |v| options[key] = v } }
      opts.on('--head-track FILE', 'Per-frame face/head data from head_track.py') { |v| options[:'head-track'] = v }
      %i[width fps port].each { |key| opts.on("--#{key} INT", Integer) { |v| options[key] = v } }
      opts.on('--python FILE', 'Python interpreter with MotionGate dependencies') { |v| options[:python] = v }
      opts.on('--no-open', 'Print the URL without opening the browser') { options[:open] = false }
      opts.on('-h', '--help') { puts opts; return }
    end
    parser.parse!(args)
    unless args.empty? && options[:project]
      abort parser.to_s
    end
    unless options[:width].between?(180, 1080) && options[:width].even? && (!options[:fps] || options[:fps].between?(1, 60))
      abort 'Use an even preview width from 180 to 1080 and FPS from 1 to 60'
    end

    Dir.mktmpdir('motiongate-preview-') do |cache|
      project = PreviewProject.new(options, cache)
      server = WEBrick::HTTPServer.new(BindAddress: '127.0.0.1', Port: options[:port],
                                       Logger: WEBrick::Log.new($stderr, WEBrick::Log::WARN),
                                       AccessLog: [], DoNotReverseLookup: true)
      host = "127.0.0.1:#{server.config.fetch(:Port)}"
      server.mount('/', EditorServlet, project, PreviewReference.new(cache, options.fetch(:python)), host, SecureRandom.hex(24))
      %w[INT TERM].each { |signal| Signal.trap(signal) { server.shutdown } }
      address = "http://#{host}"
      puts address
      $stdout.flush
      if options[:open] && !Gem.win_platform?
        opener = RUBY_PLATFORM.include?('darwin') ? 'open' : 'xdg-open'
        Thread.new { system(opener, address, out: File::NULL, err: File::NULL) }
      end
      begin
        server.start
      ensure
        project.close
      end
    end
  rescue InvalidEdit, OptionParser::ParseError, ArgumentError, SystemCallError, KeyError, JSON::ParserError => e
    abort e.message
  end
end

MotionGate.launch(ARGV) if $PROGRAM_NAME == __FILE__
