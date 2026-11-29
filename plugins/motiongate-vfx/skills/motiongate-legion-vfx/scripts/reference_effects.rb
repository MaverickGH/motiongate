# frozen_string_literal: true

require 'digest'

module MotionGate
  class ReferenceEffects
    KINDS = %w[dip-dark dip-light zoom phone panel].freeze

    def initialize(duration, fps, reference_duration, effects)
      @duration, @fps, @reference_duration = duration, fps, reference_duration
      @effects = effects
    end

    def plan(events)
      raise InvalidEdit, 'Выберите до 30 приёмов' unless events.is_a?(Array) && events.length <= 30

      events.map { |event| time_event(event) }.compact.uniq { |event| event.fetch('signature') }
    end

    def apply(planned, screens)
      planned.each do |event|
        effect = make_effect(event, screens)
        @effects << effect.merge('reference_signature' => event.fetch('signature'))
      end
    end

    private

    def numeric(value, low, high)
      unless value.is_a?(Numeric) && value.finite? && value.between?(low, high)
        raise InvalidEdit, 'Неверный тайминг или параметры приёма из референса'
      end

      value
    end

    def time_event(input)
      unless input.is_a?(Hash) && KINDS.include?(input['kind'])
        raise InvalidEdit, 'Неизвестный приём из референса'
      end

      kind = input.fetch('kind')
      start = numeric(input.fetch('start'), 0, @reference_duration)
      ending = numeric(input.fetch('end'), start, @reference_duration+0.1)
      event = {'kind' => kind, 'start' => map_time(start), 'end' => map_time(ending)}
      return if event['end']-event['start'] < 0.1-1e-6

      case kind
      when 'zoom'
        event['scale'] = numeric(input.fetch('scale'), 1.02, 1.4)
        event['reverse'] = input['reverse'] == true
        ramp_end = map_time(numeric(input.fetch('ramp_end'), start, ending))
        event['ramp_end'] = [ramp_end, (event['end']-1.0/@fps).round(6)].min
        return if event['ramp_end'] <= event['start']
      when 'phone', 'panel'
        box = input.fetch('box')
        raise InvalidEdit, 'Нужны четыре координаты графической плашки' unless box.is_a?(Array) && box.length == 4

        event['box'] = box.map { |point| numeric(point, 0, 1) }
        left, top, right, bottom = event['box']
        raise InvalidEdit, 'Неверная область графики' unless right > left && bottom > top
      end
      event['signature'] = Digest::SHA256.hexdigest(JSON.generate(event))[0, 24]
      event.merge('source_start' => start) unless @effects.any? { |effect| effect['reference_signature'] == event['signature'] }
    end

    def map_time(time)
      [((time.fdiv(@reference_duration) * @duration * @fps).round.fdiv(@fps)).round(6), @duration].min
    end

    def make_effect(event, screens)
      start, ending = event.values_at('start', 'end')
      timing = {'start' => start, 'end' => ending}
      case event.fetch('kind')
      when 'dip-dark', 'dip-light'
        timing.merge('type' => 'transition', 'variant' => event['kind'], 'plane' => 'front')
      when 'zoom'
        values = event['reverse'] ? [event['scale'], 1] : [1, event['scale']]
        keys = [start,event['ramp_end']].zip(values).map do |at, scale|
          {'at' => at, 'x' => 540, 'y' => 960, 'scale' => scale, 'angle' => 0, 'opacity' => 1, 'ease' => 'ease-in-out'}
        end
        timing.merge('type' => 'focus', 'variant' => 'source-zoom', 'plane' => 'front', 'transform_keys' => keys)
      else
        graphic(event, timing, screens)
      end
    end

    def graphic(event, timing, screens)
      start, ending = timing.values_at('start', 'end')
      count = (1..screens.length).select { |size| ending-start >= 1.46+(size-1)*0.96-1e-6 }.last
      left, top, right, bottom = event.fetch('box').zip([1080,1920,1080,1920]).map { |point, units| (point*units).round }
      if event['kind'] == 'phone' && count
        center = [(left+right)/2.0, (top+bottom)/2.0]
        draft = timing.merge('kind' => 'effect-add', 'preset' => 'phones', 'screens' => screens.first(count),
                             'position' => center)
        checked = []
        TimelineEdit.new(checked, draft, @duration).apply
        return checked.first
      end

      width, height = [[right-left,400].max,1000].min, [[bottom-top,220].max,540].min
      x = [[(left+right-width)/2,24].max,1080-width-24].min
      y = [[(top+bottom-height)/2,110].max,1390-height].min
      timing.merge('type' => 'panel', 'variant' => 'editorial', 'title' => 'Графическая вставка',
                   'box' => [x,y,x+width,y+height], 'lines' => [], 'plane' => 'front')
    end
  end
end
