# frozen_string_literal: true

require 'fileutils'
require 'json'
require 'open3'
require 'securerandom'

module MotionGate
  class PreviewExport
    def initialize(cache, category: "video", filename: "motiongate.mp4")
      @cache = cache
      @category = category
      @filename = filename
      @lock = Mutex.new
    end

    def start(state, settings, &command)
      @lock.synchronize do
        if @job && @job['revision'] == state.fetch('revision') && @job['settings'] == settings && @job['status'] != 'failed'
          return @job.dup
        end
        if @job && @job['status'] == 'rendering'
          raise InvalidEdit, 'Дождитесь текущего экспорта'
        end

        key = SecureRandom.hex(12)
        @job = {'key' => key, 'revision' => state.fetch('revision'), 'status' => 'rendering', 'progress' => 0, 'settings' => settings}
        @worker = Thread.new { render(key, state, settings.fetch('count'), command) }
        @job.dup
      end
    end

    def status(key)
      @lock.synchronize { @job && @job['key'] == key ? @job.dup : nil }
    end

    def file(key)
      current = status(key)
      File.join(@cache, "#{@category}-#{key}", @filename) if current && current['status'] == 'ready'
    end

    def close
      worker = @lock.synchronize do
        @closing = true
        Process.kill('TERM', @pid) if @pid
        @worker
      rescue Errno::ESRCH
        @worker
      end
      worker&.join
    end

    private

    def update(changes)
      @lock.synchronize { @job.merge!(changes) }
    end

    def render(key, state, frames, command)
      dir = File.join(@cache, "#{@category}-#{key}")
      FileUtils.mkdir_p(dir)
      timeline, captions, out = ['timeline.json', 'captions.json', @filename].map { |name| File.join(dir, name) }
      File.write(timeline, JSON.generate(state.fetch('timeline')))
      File.write(captions, JSON.generate(state.fetch('captions')))
      last = ''
      ok = false
      Open3.popen2e(*command.call(timeline, captions, out)) do |stdin, stream, process|
        stdin.close
        @lock.synchronize do
          @pid = process.pid
          Process.kill('TERM', @pid) if @closing
        end
        stream.each_line do |line|
          if (progress = /\A(\d+)\/\d+\s*\z/.match(line))
            update('progress' => [99, 100 * progress[1].to_i / frames].min)
          else
            last = line.strip
          end
        end
        ok = process.value.success? && File.file?(out) && File.size(out).positive?
      end
      @lock.synchronize { @pid = nil }
      if ok
        update('status' => 'ready', 'progress' => 100, 'url' => "/export/#{@category}/#{key}#{File.extname(@filename)}")
      else
        warn "MotionGate export: #{last}"
        update('status' => 'failed', 'error' => 'Экспорт остановился. Подробности в терминале.')
      end
    rescue StandardError => error
      warn error.message
      update('status' => 'failed', 'error' => 'Не удалось собрать файл. Подробности в терминале.')
    ensure
      @lock.synchronize { @pid = nil if @job['key'] == key }
    end
  end
end
