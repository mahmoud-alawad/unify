class User
attr_reader :name, :age
def initialize(name,age)
@name=name
@age=age
end
def label
"#{name.strip} (#{age})"
end
def greeting
if age >= 18
"Hello, #{label}"
else
"Hi, #{name.upcase}"
end
end
end

users=[User.new("ada",36),User.new("linus",17)]
users.each do |user|
puts user.greeting
end
