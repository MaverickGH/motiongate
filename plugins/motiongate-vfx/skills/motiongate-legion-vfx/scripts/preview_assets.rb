# frozen_string_literal: true

require 'base64'
require 'fileutils'
require 'json'
require 'net/http'
require 'open3'
require 'openssl'
require 'securerandom'
require 'uri'

module MotionGate
  class PreviewAssets
    MAX_BYTES = 8 * 1024 * 1024
    MAX_REQUEST = 4 * ((MAX_BYTES + 2) / 3) + 32_768
    MODEL = 'gpt-image-2.5-sunburst'
    ENDPOINT = URI('https://api.openai.com/v1/images/generations')
    DIRECTION = 'Photorealistic single object icon for an editorial diagram. Center the silhouette, leave padding, use soft studio lighting and a transparent background. No lettering or watermark.'

    def initialize(python, key: ENV['OPENAI_API_KEY'])
      @python = python
      @key = key.to_s.strip
    end

    def generation_available?
      !@key.empty?
    end

    def upload(input)
      origin = input.fetch('origin', 'capture')
      unless %w[capture official].include?(origin)
        raise InvalidEdit, 'Выберите реальный снимок или официальный материал'
      end

      source = one_line(input.fetch('source', ''), 1000)
      filename = input.fetch('filename', 'Скриншот').to_s.tr('\\', '/').split('/').last.to_s
      # Only descriptive provenance comes from the filename. Storage names are assigned below.
      filename = filename.gsub(/[[:cntrl:]]/, '')[0, 250]
      [decode(input.fetch('image')), origin, source.empty? ? "Локальный файл — #{filename}" : source]
    end

    def generate(input)
      raise InvalidEdit, 'Для генерации запустите редактор с OPENAI_API_KEY' unless generation_available?

      subject = one_line(input.fetch('prompt'), 640)
      raise InvalidEdit, 'Опишите, какую иконку сгенерировать' if subject.empty?

      prompt = "#{DIRECTION} Subject: #{subject}"
      payload = {model: MODEL, prompt: prompt, n: 1, size: '1024x1024',
                 quality: 'medium', background: 'transparent', output_format: 'webp'}
      encoded = request_image(payload)
      bytes = decode(encoded)
      [bytes, 'generated', "OpenAI #{MODEL} — #{prompt}"]
    rescue Net::OpenTimeout, Net::ReadTimeout, IOError, SocketError, SystemCallError, OpenSSL::SSL::SSLError
      raise InvalidEdit, 'Не удалось получить ответ OpenAI. Проверьте сеть и повторите генерацию.'
    end

    def store(asset_root, bytes)
      FileUtils.mkdir_p(asset_root)
      root = File.realpath(asset_root)
      directory = File.join(root, 'editor-assets')
      FileUtils.mkdir_p(directory)
      raise InvalidEdit, 'Папка editor-assets должна находиться внутри папки ассетов' unless File.realpath(directory) == directory

      normalized, _, result = Open3.capture3(@python, File.join(__dir__, 'normalize_graphic.py'),
                                             stdin_data: bytes, binmode: true)
      unless result.success? && !normalized.empty?
        raise InvalidEdit, 'Загрузите статичное PNG, WebP или JPEG до 8 МБ и 25 мегапикселей'
      end

      name = "#{SecureRandom.hex(16)}.webp"
      file = File.join(directory, name)
      complete = false
      File.open(file, File::WRONLY | File::CREAT | File::EXCL, 0o600) do |output|
        begin
          output.write(normalized)
          complete = true
        ensure
          File.delete(file) unless complete
        end
      end
      [File.join('editor-assets', name), file]
    end

    private

    def one_line(value, limit)
      unless value.is_a?(String) && value.length <= limit && !value.match?(/[[:cntrl:]]/)
        raise InvalidEdit, "Введите до #{limit} символов в одной строке"
      end

      value.strip
    end

    def decode(encoded)
      if !encoded.is_a?(String) || encoded.bytesize > MAX_REQUEST
        raise InvalidEdit, 'Изображение должно занимать не более 8 МБ'
      end

      bytes = Base64.strict_decode64(encoded)
      raise InvalidEdit, 'Изображение должно занимать от 1 байта до 8 МБ' unless bytes.bytesize.between?(1, MAX_BYTES)

      bytes
    rescue ArgumentError
      raise InvalidEdit, 'Не удалось прочитать данные изображения'
    end

    def request_image(payload)
      request = Net::HTTP::Post.new(ENDPOINT)
      request['Authorization'] = "Bearer #{@key}"
      request['Content-Type'] = 'application/json'
      request.body = JSON.generate(payload)

      response = Net::HTTP.start(ENDPOINT.host, ENDPOINT.port, use_ssl: true,
                                 open_timeout: 8, read_timeout: 180, max_retries: 0) do |http|
        http.request(request)
      end
      unless response.is_a?(Net::HTTPSuccess)
        case response.code
        when '401', '403'
          raise InvalidEdit, 'OpenAI отклонил ключ или доступ к модели'
        when '429'
          raise InvalidEdit, 'OpenAI сообщил об ограничении запросов или исчерпанной квоте'
        else
          raise InvalidEdit, "OpenAI не создал изображение (HTTP #{response.code})"
        end
      end
      encoded = JSON.parse(response.body).dig('data', 0, 'b64_json')
      raise InvalidEdit, 'OpenAI не вернул изображение' unless encoded.is_a?(String)

      encoded
    rescue JSON::ParserError, TypeError
      raise InvalidEdit, 'OpenAI вернул ответ в неожиданном формате'
    end
  end
end
