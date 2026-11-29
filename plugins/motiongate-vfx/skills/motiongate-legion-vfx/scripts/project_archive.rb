# frozen_string_literal: true

require 'digest'
require 'json'

module MotionGate
  class ProjectArchive
    ASSET_KEYS = %w[image background].freeze
    MANAGED_IMAGE = /\A[0-9a-f]{32}\.webp\z/

    def initialize(state, sequence)
      @state = JSON.parse(JSON.generate(state))
      @sequence = sequence
      @files = {}
      @asset_paths = {}
    end

    def plan
      inputs = @state.fetch('inputs')
      inputs.each do |key, original|
        next unless original.is_a?(String)

        extension = File.extname(original).downcase.gsub(/[^a-z0-9.]/, '')
        name = "inputs/#{key}#{extension}"
        include_file(name, original)
        inputs[key] = name
      end

      timeline = @state.fetch('timeline')
      root = timeline.fetch('asset_root')
      rewrite_assets(timeline.fetch('effects'), root)
      Dir.glob(File.join(root, 'editor-assets', '*.webp')).each do |source|
        name = File.basename(source)
        include_file("assets/editor-assets/#{name}", source) if MANAGED_IMAGE.match?(name) && File.file?(source)
      end
      timeline['asset_root'] = 'assets'
      @sequence.package_files(@state).each { |name, file| include_file("project-media/#{name}", file) }
      {'project' => @state, 'files' => @files}
    end

    private

    def include_file(name, path)
      unless File.file?(path) && File.readable?(path)
        raise InvalidEdit, "В проекте отсутствует файл #{File.basename(path)}"
      end

      @files[name] = path
    end

    def rewrite_assets(value, root)
      case value
      when Array
        value.each { |item| rewrite_assets(item, root) }
      when Hash
        value.each do |key, item|
          if ASSET_KEYS.include?(key) && item.is_a?(String) && !item.empty?
            source = File.expand_path(item, root)
            value[key] = @asset_paths[source] ||= begin
              base = File.basename(source)
              if File.dirname(source) == File.join(root, 'editor-assets') && MANAGED_IMAGE.match?(base)
                relative = "editor-assets/#{base}"
              else
                extension = File.extname(base).downcase.gsub(/[^a-z0-9.]/, '')
                relative = "images/#{Digest::SHA256.hexdigest(source)[0, 24]}#{extension}"
              end
              include_file("assets/#{relative}", source)
              relative
            end
          else
            rewrite_assets(item, root)
          end
        end
      end
    end
  end
end
