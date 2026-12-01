# frozen_string_literal: true

require 'json'
require 'open3'
require 'tmpdir'
require_relative 'legion_preset'

module MotionGate
  class PreviewReference
    FORMATS = {'mp4' => 'mov', 'mov' => 'mov', 'mkv' => 'matroska', 'webm' => 'matroska'}.freeze
    MAX_SECONDS = LegionPreset::REFERENCE_LIMIT
    MAX_CANDIDATES = 1000

    def initialize(cache, python)
      @cache = cache
      @python = python
      @lock = Mutex.new
    end

    def scan(extension)
      demuxer = FORMATS[extension] || raise(InvalidEdit, 'Референс должен быть MP4, MOV, MKV или WebM')
      @lock.synchronize do
        Dir.mktmpdir('reference-', @cache) do |directory|
          path = File.join(directory, "reference.#{extension}")
          size = 0
          File.open(path, 'wb', 0o600) do |target|
            yield lambda { |bytes|
              size += bytes.bytesize
              raise InvalidEdit, 'Референс должен занимать до 250 МБ' if size > PreviewSequence::MAX_UPLOAD

              target.write(bytes)
            }
          end
          analyze(path, demuxer)
        end
      end
    end

    private

    def analyze(path, demuxer)
      input = ['-protocol_whitelist', 'file,pipe', '-f', demuxer]
      output, _, status = Open3.capture3('ffprobe', '-v', 'error', *input, '-select_streams', 'V:0',
                                        '-show_entries', 'stream=width,height,duration:format=duration', '-of', 'json', path)
      raise InvalidEdit, 'Не удалось прочитать референс' unless status.success?

      info = JSON.parse(output)
      stream = info.fetch('streams', []).first || raise(InvalidEdit, 'В референсе нет видео')
      duration = Float(stream['duration'], exception: false) || Float(info.dig('format', 'duration'), exception: false)
      unless duration&.finite? && duration.between?(0.5, MAX_SECONDS)
        raise InvalidEdit, "Выберите референс длительностью от 0,5 до #{MAX_SECONDS} секунд"
      end
      width, height = stream.values_at('width', 'height')
      unless [width, height].all? { |value| value.is_a?(Integer) && value.between?(16, 4096) }
        raise InvalidEdit, 'Поддерживается размер кадра от 16 до 4096 пикселей по каждой стороне'
      end

      filters = "scale=320:320:force_original_aspect_ratio=decrease,select='gt(scene,0.10)',metadata=print:key=lavfi.scene_score:file=-"
      detected, _, result = Open3.capture3('ffmpeg', '-v', 'error', '-nostdin', '-threads', '2', *input, '-i', path,
                                           '-t', duration.to_s, '-map', '0:V:0', '-filter_threads', '2',
                                           '-vf', filters, '-an', '-f', 'null', '-')
      raise InvalidEdit, 'Не удалось декодировать видео для поиска склеек' unless result.success?

      candidates = detected.scan(/pts_time:([0-9.e+-]+)\n(?:\[.*?\]\s*)?lavfi\.scene_score=([0-9.]+)/).map do |time, score|
        at = time.to_f
        {'at' => at, 'score' => score.to_f} if at.positive? && at < duration
      end
      candidates = candidates.compact.max_by(MAX_CANDIDATES) { |cut| cut['score'] }.sort_by { |cut| cut['at'] }
      analyzed, diagnostic, status = Open3.capture3(@python, File.join(__dir__, 'reference_vision.py'),
                                                      path, demuxer, width.to_s, height.to_s, duration.to_s)
      raise RenderFailure, "Не удалось разобрать движение: #{diagnostic}" unless status.success?

      look, diagnostic, status = Open3.capture3(@python, File.join(__dir__, 'reference_look.py'),
                                                  path, demuxer, width.to_s, height.to_s, duration.to_s)
      raise RenderFailure, "Не удалось разобрать цвет и CAPS: #{diagnostic}" unless status.success?

      JSON.parse(analyzed).merge('look' => JSON.parse(look), 'duration' => duration, 'width' => width, 'height' => height, 'candidates' => candidates, 'audio_onsets' => audio_onsets(path, input, duration))
    end
    # Short energy rises are timing hints, not a reconstruction of music or sound effects.
    def audio_onsets(path, input, duration)
      pcm, _, status = Open3.capture3('ffmpeg', '-v', 'error', '-nostdin', '-threads', '2', *input, '-i', path,
                                      '-t', duration.to_s, '-map', '0:a:0', '-vn', '-ac', '1', '-ar', '16000',
                                      '-f', 's16le', '-', binmode: true)
      return [] unless status.success? && !pcm.empty?

      block = 320
      energy = pcm.unpack('s<*').each_slice(block).map do |slice|
        10*Math.log10([1, slice.sum { |sample| sample*sample }.fdiv(slice.length)].max)-90.3
      end
      candidates = (5...energy.length-1).map do |i|
        current = (energy[i]+energy[i+1])/2
        history = energy[(i-5)...i].sort[2]
        lift = current-history
        [(i+0.5)*0.02, lift] if current > -43 && lift > 8
      end.compact
      accepted = []
      candidates.sort_by { |_, lift| -lift }.each do |at, _|
        next if at >= duration || accepted.any? { |used| (used-at).abs < 0.16 }

        accepted << at.round(3)
        break if accepted.length >= LegionPreset::MAX_ONSETS
      end
      accepted.sort
    end
  end
end
