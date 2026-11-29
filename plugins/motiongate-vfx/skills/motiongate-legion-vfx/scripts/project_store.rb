# frozen_string_literal: true

require 'fileutils'
require 'json'
require 'pathname'
require 'tempfile'

module MotionGate
  class ProjectStore
    LIMIT = 12
    CHECKPOINT = /\A(\d{12})\.json\z/

    def initialize(path)
      @path = path
      @base = File.dirname(path)
      @journal = "#{path}.autosave"
    end

    def load
      primary = read(@path)
      backup = checkpoint_paths.lazy.map { |path| read_checkpoint(path) }.find { |value| value }
      if backup && (!primary || backup.fetch('revision') > primary.fetch('revision'))
        [backup, true]
      elsif primary
        [primary, false]
      elsif File.exist?(@path) || !checkpoint_paths.empty?
        raise InvalidEdit, 'Проект повреждён. Подходящей точки автосохранения не найдено.'
      else
        [nil, false]
      end
    end

    def save(state, expected:)
      FileUtils.mkdir_p(@journal, mode: 0o700)
      File.open(File.join(@journal, '.lock'), File::RDWR | File::CREAT, 0o600) do |lock|
        lock.flock(File::LOCK_EX)
        current, = load
        unless current&.fetch('revision') == expected
          raise Conflict, 'Проект сохранён из другого окна. Заново откройте редактор.'
        end

        encoded = JSON.generate(disk_state(state)) + "\n"
        revision = state.fetch('revision')
        if !current || current.fetch('revision') != revision
          write(checkpoint_path(revision), encoded)
        elsif !File.file?(checkpoint_path(revision))
          write(checkpoint_path(revision), encoded)
        end
        write(@path, encoded)
        checkpoint_paths.drop(LIMIT).each { |path| FileUtils.rm_f(path) }
      end
    end

    def next_revision(current)
      [current, *checkpoint_paths.map { |file| CHECKPOINT.match(File.basename(file))[1].to_i }].max + 1
    end

    def checkpoints
      checkpoint_paths.map do |path|
        state = read_checkpoint(path)
        if state
          {'revision' => state.fetch('revision'), 'saved_at' => File.mtime(path).to_i}
        end
      end.compact
    end

    def checkpoint(revision)
      raise InvalidEdit, 'Точка восстановления не найдена' unless revision.is_a?(Integer) && revision.between?(0, 999_999_999_999)

      read_checkpoint(checkpoint_path(revision)) || raise(InvalidEdit, 'Точка восстановления не найдена')
    end

    def resolve(path)
      File.expand_path(path, @base)
    end

    def runtime_state(state)
      copy = JSON.parse(JSON.generate(state))
      timeline = copy.fetch('timeline')
      timeline['asset_root'] = resolve(timeline.fetch('asset_root', '.'))
      copy
    end

    private

    def read(path)
      state = JSON.parse(File.read(path, encoding: 'UTF-8'))
      if state.is_a?(Hash) && state['version'] == 1 && state['revision'].is_a?(Integer) &&
         state['revision'].between?(0, 999_999_999_999) && state['timeline'].is_a?(Hash) &&
         state['timeline']['effects'].is_a?(Array) && state['captions'].is_a?(Array) &&
         (!state.key?('inputs') || state['inputs'].is_a?(Hash))
        state
      end
    rescue JSON::ParserError, Errno::ENOENT
      nil
    end

    def read_checkpoint(path)
      value = read(path)
      value if value && value.fetch('revision') == CHECKPOINT.match(File.basename(path))[1].to_i
    end

    def checkpoint_path(revision)
      File.join(@journal, format('%012d.json', revision))
    end

    def checkpoint_paths
      Dir.glob(File.join(@journal, '*.json')).select { |file| CHECKPOINT.match?(File.basename(file)) }.sort.reverse
    end

    def disk_state(state)
      copy = JSON.parse(JSON.generate(state))
      timeline = copy.fetch('timeline')
      timeline['asset_root'] = local_path(timeline.fetch('asset_root'))
      inputs = copy.fetch('inputs')
      inputs.each do |key, value|
        inputs[key] = local_path(value) if value.is_a?(String)
      end
      copy
    end

    def local_path(path)
      absolute = Pathname.new(resolve(path))
      relative = absolute.relative_path_from(Pathname.new(@base))
      relative.each_filename.first == '..' ? absolute.to_s : relative.to_s
    end

    def write(path, text)
      Tempfile.create(['.motiongate-', '.json'], File.dirname(path)) do |file|
        file.write(text)
        file.flush
        file.fsync
        File.rename(file.path, path)
      end
      begin
        File.open(File.dirname(path), File::RDONLY, &:fsync)
      rescue Errno::EINVAL, Errno::ENOTSUP
        # Some filesystems do not support directory fsync.
        nil
      end
    end
  end
end
